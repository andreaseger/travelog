import { schema, type Db } from "@travelog/domain/db";
import { zValidator } from "@hono/zod-validator";
import { STOPS_LOOK, THEME } from "@travelog/domain/schema";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { AGENT_ACCESS, createAgentToken, listAgentTokens, revokeAgentToken } from "./agent-tokens.ts";
import { type Auth, mcpAvailable } from "./auth.ts";
import { seedDemoTrip } from "../demo.ts";
import { drawing, E2E_PICTURES, type FakePaperless } from "../integrations/fakes.ts";
import type { PaperlessClient } from "../integrations/types.ts";
import { requireAuth } from "./principal.ts";

const LookPatch = z.strictObject({
  theme: z.enum(THEME).optional(),
  stopsLook: z.enum(STOPS_LOOK).optional(),
});

const NewAgentToken = z.strictObject({
  name: z.string().trim().min(1).max(100),
  access: z.enum(AGENT_ACCESS),
  /** Null: until revoked. */
  expiresInDays: z.number().int().min(1).max(3660).nullable(),
});

const ONLY_PERSON = { error: "Only a signed-in person can do this" };

function lookOf(db: Db, userId: string) {
  const { theme, stopsLook } = schema.user;
  const row = db.select({ theme, stopsLook }).from(schema.user).where(eq(schema.user.id, userId)).get();
  return row ?? { theme: "system" as const, stopsLook: "monochrome" as const };
}

/**
 * `GET /me`: who is signed in, or 401. `GET /me/passkeys`: their passkeys, without the keys.
 * `/me/look`: how the app looks to them.
 * `/me/devices`: where they are signed in, without the session tokens, and signing one out.
 * `/me/agent-tokens`: their Agent tokens for MCP (agent-tokens.ts); the secret only in the answer to POST.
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
  // Tokens only work on /mcp; without it (see mcpAvailable) none are made.
  .use("/me/agent-tokens/*", async (c, next) =>
    mcpAvailable(c.var.config) ? next() : c.json({ error: "MCP is off on this server" }, 404),
  )
  .get("/me/agent-tokens", requireAuth, (c) => {
    const { principal, db } = c.var;
    if (principal.kind !== "user") return c.json(ONLY_PERSON, 403);
    return c.json(listAgentTokens(db, principal.userId));
  })
  .post("/me/agent-tokens", requireAuth, zValidator("json", NewAgentToken), (c) => {
    const { principal, db } = c.var;
    if (principal.kind !== "user") return c.json(ONLY_PERSON, 403);
    return c.json(createAgentToken(db, principal.userId, c.req.valid("json")), 201);
  })
  .delete("/me/agent-tokens/:id", requireAuth, (c) => {
    const { principal, db } = c.var;
    if (principal.kind !== "user") return c.json(ONLY_PERSON, 403);
    if (!revokeAgentToken(db, principal.userId, c.req.param("id")))
      return c.json({ error: "That token is gone already" }, 404);
    return c.body(null, 204);
  })
  .get("/me/look", requireAuth, (c) => c.json(lookOf(c.var.db, c.var.principal.userId)))
  .patch("/me/look", requireAuth, zValidator("json", LookPatch), (c) => {
    const { principal, db } = c.var;
    if (principal.kind !== "user") return c.json({ error: "Only a signed-in person can do this" }, 403);
    const patch = c.req.valid("json");
    if (Object.keys(patch).length > 0)
      db.update(schema.user).set(patch).where(eq(schema.user.id, principal.userId)).run();
    return c.json(lookOf(db, principal.userId));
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
export function testLoginRoutes(auth: Auth, paperless: PaperlessClient | null) {
  return (
    new Hono<AppEnv>()
      .post("/login", async (c) =>
        auth.api.e2eLogin({ body: await c.req.json(), headers: c.req.raw.headers, asResponse: true }),
      )
      // Ideas are there for everyone, so a test starts without those of the one before.
      .post("/reset", (c) => {
        c.var.db.delete(schema.trip).run();
        c.var.db.delete(schema.spot).run();
        return c.body(null, 204);
      })
      // Gives the signed-in user the demo Trip, so e2e tests and screenshots start from real data.
      .post("/seed", requireAuth, (c) => c.json(seedDemoTrip(c.var.db, c.var.principal.userId), 201))
      // The made-up photos, in place of images.unsplash.com.
      .get("/pictures/:id", (c) => {
        const photo = E2E_PICTURES.find((p) => p.id === c.req.param("id"));
        if (!photo) return c.notFound();
        return c.body(drawing(photo.color), 200, { "content-type": "image/svg+xml" });
      })
      // Puts a document into the made-up Paperless, as if it had come in by email.
      .post("/paperless", async (c) => {
        if (!paperless || !("add" in paperless)) return c.notFound();
        return c.json({ id: (paperless as FakePaperless).add(await c.req.json()) }, 201);
      })
  );
}
