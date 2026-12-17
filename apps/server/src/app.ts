import { Hono } from "hono";
import type { Db } from "@travelog/domain/db";
import type { Auth } from "./auth/auth.ts";
import type { Principal, ResolvePrincipal } from "./auth/principal.ts";
import { meRoutes, testLoginRoutes } from "./auth/routes.ts";
import type { Config } from "./config.ts";

export type AppDeps = { db: Db; config: Config; auth: Auth; resolvePrincipal: ResolvePrincipal };
export type AppEnv = { Variables: AppDeps & { principal: Principal } };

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

  // better-auth: magic link, passkeys, session (see src/auth/auth.ts).
  app.on(["GET", "POST"], "/api/auth/*", (c) => deps.auth.handler(c.req.raw));
  if (deps.config.E2E) app.route("/api/test", testLoginRoutes(deps.auth));

  const api = new Hono<AppEnv>()
    .get("/health", (c) => c.json({ ok: true }))
    // Public settings the web app needs at runtime. Nothing secret here: the Maps key is a browser key.
    .get("/config", (c) => c.json({ googleMapsApiKey: deps.config.GOOGLE_MAPS_API_KEY ?? null }))
    .route("/", meRoutes);

  const routes = app.route("/api", api);
  return routes;
}

export type AppType = ReturnType<typeof createApp>;
