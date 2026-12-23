import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../app.ts";

/** Who is making a request: a signed-in person, or an agent through an MCP token. */
export type Principal = {
  kind: "user" | "agent";
  userId: string;
  /** Shown in the change history, e.g. "Andreas" or "Claude". */
  name: string;
  /** Free-form device hint for the history, e.g. "phone". */
  device?: string;
  canWrite: boolean;
  canDelete: boolean;
};

/** Resolves the principal from a request (session cookie, bearer token…); null when anonymous. */
export type ResolvePrincipal = (req: Request) => Promise<Principal | null>;

/** Rejects anonymous requests with 401 and exposes `c.var.principal`. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const principal = await c.var.resolvePrincipal(c.req.raw);
  if (!principal) return c.json({ error: "unauthorized" }, 401);
  c.set("principal", principal);
  await next();
});
