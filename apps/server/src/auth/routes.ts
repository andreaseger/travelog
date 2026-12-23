import { schema } from "@travelog/domain/db";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import type { Auth } from "./auth.ts";
import { seedDemoTrip } from "../demo.ts";
import { requireAuth } from "./principal.ts";

/**
 * `GET /me`: who is signed in, or 401. `GET /me/passkeys`: their passkeys, without the keys.
 * `/me/devices`: where they are signed in, without the session tokens, and signing one out.
 */
export const meRoutes = new Hono<AppEnv>()
  .get("/me/passkeys", requireAuth, (c) => {
    // Adding, renaming and removing go through better-auth (/api/auth/passkey/*), which checks the
    // owner itself; it just doesn't know when one was last used.
    const { principal, db } = c.var;
    const rows = db
      .select()
      .from(schema.passkey)
      .where(eq(schema.passkey.userId, principal.userId))
      .orderBy(asc(schema.passkey.createdAt))
      .all();
    return c.json(
      rows.map((p) => ({
        id: p.id,
        name: p.name,
        createdAt: p.createdAt?.toISOString() ?? null,
        lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
        /** Kept by a password manager or account, so it works on the other devices signed in there. */
        synced: p.backedUp,
        /** How a browser reaches it: "internal" is built in, "usb" and "nfc" a security key. */
        transports: p.transports?.split(",").filter(Boolean) ?? [],
      })),
    );
  })
  // better-auth's own list hands out the tokens, and so wants a sign-in from the last day.
  .get("/me/devices", requireAuth, (c) => {
    const { principal, db } = c.var;
    const { session } = schema;
    const rows = db
      .select({ id: session.id, userAgent: session.userAgent, lastSeen: session.updatedAt })
      .from(session)
      .where(and(eq(session.userId, principal.userId), gt(session.expiresAt, new Date())))
      .orderBy(desc(session.updatedAt))
      .all();
    return c.json(rows.map((row) => ({ ...row, lastSeen: row.lastSeen.toISOString() })));
  })
  .delete("/me/devices/:id", requireAuth, (c) => {
    const { principal, db } = c.var;
    if (principal.kind !== "user") return c.json({ error: "Only a signed-in person can do this" }, 403);
    const { session } = schema;
    const gone = db
      .delete(session)
      .where(and(eq(session.id, c.req.param("id")), eq(session.userId, principal.userId)))
      .returning({ id: session.id })
      .all();
    if (gone.length === 0) return c.json({ error: "That device isn't signed in any more" }, 404);
    return c.body(null, 204);
  })
  .get("/me", requireAuth, async (c) => {
    const { principal, db } = c.var;
    const [row] = await db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, principal.userId));
    return c.json({
      id: principal.userId,
      kind: principal.kind,
      name: principal.name,
      email: row?.email ?? null,
    });
  });

/**
 * `POST /login { email, name? }`: signs in without a mail round trip, creating the user if needed.
 * Mounted only when E2E=1, so Playwright can start each test signed in.
 */
export function testLoginRoutes(auth: Auth) {
  return (
    new Hono<AppEnv>()
      .post("/login", async (c) =>
        auth.api.e2eLogin({ body: await c.req.json(), headers: c.req.raw.headers, asResponse: true }),
      )
      // Gives the signed-in user the demo Trip, so e2e tests and screenshots start from real data.
      .post("/seed", requireAuth, (c) => c.json(seedDemoTrip(c.var.db, c.var.principal.userId), 201))
  );
}
