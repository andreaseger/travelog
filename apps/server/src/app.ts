import { Hono } from "hono";
import type { Db } from "@travelog/domain/db";
import type { Config } from "./config.ts";

export type AppDeps = { db: Db; config: Config };
export type AppEnv = { Variables: AppDeps };

/** Builds the whole HTTP app. Tests call this with an in-memory database and use `app.request()`. */
export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("db", deps.db);
    c.set("config", deps.config);
    await next();
  });

  const api = new Hono<AppEnv>().get("/health", (c) => c.json({ ok: true }));

  const routes = app.route("/api", api);
  return routes;
}

export type AppType = ReturnType<typeof createApp>;
