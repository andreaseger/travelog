import { Hono } from "hono";
import type { Db } from "@travelog/domain/db";
import type { MemberRole } from "@travelog/domain/schema";
import type { Auth } from "./auth/auth.ts";
import { type Principal, requireAuth, type ResolvePrincipal } from "./auth/principal.ts";
import { meRoutes, testLoginRoutes } from "./auth/routes.ts";
import type { Config } from "./config.ts";
import { idempotency, permission, tripMember } from "./routes/middleware.ts";
import { planRoutes } from "./routes/plan.ts";
import { routeRoutes } from "./routes/route.ts";
import { shareRoutes, sharingRoutes } from "./routes/sharing.ts";
import { tripRoutes } from "./routes/trips.ts";
import { DomainError } from "./services/core.ts";

export type AppDeps = { db: Db; config: Config; auth: Auth; resolvePrincipal: ResolvePrincipal };
export type AppEnv = {
  Variables: AppDeps & {
    principal: Principal;
    /** Set on /trips/:tripId routes once the principal is known to be a member. */
    tripId: string;
    role: MemberRole;
  };
};

const STATUS = { notFound: 404, invalid: 400, conflict: 409, forbidden: 403 } as const;

/** Builds the whole HTTP app. Tests call this with an in-memory database and use `app.request()`. */
export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("db", deps.db);
    c.set("config", deps.config);
    c.set("auth", deps.auth);
    c.set("resolvePrincipal", deps.resolvePrincipal);
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof DomainError) return c.json({ error: err.message }, STATUS[err.kind]);
    // A client-made id that already exists.
    if (err.message.includes("UNIQUE constraint failed")) return c.json({ error: "Already exists" }, 409);
    console.error(err);
    return c.json({ error: "Internal error" }, 500);
  });

  // better-auth: magic link, passkeys, session (see src/auth/auth.ts).
  app.on(["GET", "POST"], "/api/auth/*", (c) => deps.auth.handler(c.req.raw));
  if (deps.config.E2E) app.route("/api/test", testLoginRoutes(deps.auth));

  const api = new Hono<AppEnv>()
    .get("/health", (c) => c.json({ ok: true }))
    // Public settings the web app needs at runtime. Nothing secret here: the Maps key is a browser key.
    .get("/config", (c) => c.json({ googleMapsApiKey: deps.config.GOOGLE_MAPS_API_KEY ?? null }))
    .route("/", meRoutes)
    .route("/share", shareRoutes)
    // "/x/*" also matches "/x". Order matters: unknown Trips are a 404 before any 403.
    .use("/trips/*", requireAuth)
    .use("/trips/:tripId/*", tripMember)
    .use("/trips/*", permission, idempotency)
    .route("/trips", tripRoutes)
    .route("/trips/:tripId", routeRoutes)
    .route("/trips/:tripId", planRoutes)
    .route("/trips/:tripId", sharingRoutes);

  const routes = app.route("/api", api);
  return routes;
}

export type AppType = ReturnType<typeof createApp>;
