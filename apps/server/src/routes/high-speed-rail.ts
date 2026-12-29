import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { requireAuth } from "../auth/principal.ts";
import { DomainError } from "../services/core.ts";
import { mayEditDefaults } from "../services/settings.ts";
import { ctxOf, permission } from "./middleware.ts";

/**
 * The world's high-speed railways on the map (mounted at /high-speed-rail). Reading needs no session: the map behind a Share link shows them too.
 */
export const highSpeedRailRoutes = new Hono<AppEnv>()
  .get("/", (c) => c.json(c.var.highSpeedRail.status()))
  .post("/", requireAuth, permission, (c) => {
    if (!mayEditDefaults(ctxOf(c), c.var.config))
      throw new DomainError("forbidden", "Only people of this server can update the map for everyone");
    return c.json(c.var.highSpeedRail.update(), 202);
  })
  // GeoJSON. Asked for with `?of=<fetchedAt>`, so a browser can keep it until there is a newer one.
  .get("/lines", (c) => {
    const { highSpeedRail } = c.var;
    const json = JSON.stringify({ type: "MultiLineString", coordinates: highSpeedRail.lines() });
    c.header("content-type", "application/json");
    c.header("vary", "accept-encoding");
    c.header(
      "cache-control",
      c.req.query("of") === highSpeedRail.status().fetchedAt
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    );
    if (!/\bgzip\b/.test(c.req.header("accept-encoding") ?? "")) return c.body(json);
    // Half a megabyte otherwise.
    c.header("content-encoding", "gzip");
    return c.body(Bun.gzipSync(json));
  });
