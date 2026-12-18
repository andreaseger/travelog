import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import type { Auth } from "./auth.ts";
import { seedDemoTrip } from "../demo.ts";
import { requireAuth } from "./principal.ts";

/** `GET /me`: who is signed in, or 401. */
export const meRoutes = new Hono<AppEnv>().get("/me", requireAuth, async (c) => {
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
