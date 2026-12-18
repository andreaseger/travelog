import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "../app.ts";
import { type Ctx, DomainError } from "../services/core.ts";
import { requireMember } from "../services/trips.ts";

/** The service context for a request. */
export const ctxOf = (c: Context<AppEnv>): Ctx => ({ db: c.var.db, principal: c.var.principal });

/** Only members of a Trip (Owner or Co-editor) reach its routes; everyone else gets a 404. */
export const tripMember = createMiddleware<AppEnv>(async (c, next) => {
  const tripId = c.req.param("tripId");
  if (!tripId) throw new DomainError("notFound", "Trip not found");
  c.set("tripId", tripId);
  c.set("role", requireMember(c.var.db, tripId, c.var.principal.userId));
  await next();
});

/** Writes need `canWrite`, deletes `canDelete` (an agent's token may have neither). */
export const permission = createMiddleware<AppEnv>(async (c, next) => {
  const { method } = c.req;
  const { principal } = c.var;
  if (method === "DELETE" && !principal.canDelete) return c.json({ error: "Deleting is not allowed" }, 403);
  if (method !== "GET" && method !== "HEAD" && !principal.canWrite) {
    return c.json({ error: "Writing is not allowed" }, 403);
  }
  await next();
});

/**
 * Writes with an `Idempotency-Key` header run once per principal and key: a repeat gets the stored
 * response and writes nothing, so an agent or a phone can safely retry.
 */
export const idempotency = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header("idempotency-key");
  if (!header || c.req.method === "GET" || c.req.method === "HEAD") return next();
  const principal = `${c.var.principal.kind}:${c.var.principal.userId}`;
  const key = `${principal}:${header}`;
  const { db } = c.var;
  const stored = db.select().from(schema.idempotencyKey).where(eq(schema.idempotencyKey.key, key)).get();
  if (stored) {
    c.header("idempotent-replayed", "true");
    if (stored.body === null) return c.body(null, stored.status as 204);
    return c.json(stored.body, stored.status as ContentfulStatusCode);
  }
  await next();
  if (c.res.status >= 500) return;
  const text = await c.res.clone().text();
  db.insert(schema.idempotencyKey)
    .values({ key, principal, status: c.res.status, body: text ? JSON.parse(text) : null })
    .onConflictDoNothing()
    .run();
});
