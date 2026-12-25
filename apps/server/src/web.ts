import { existsSync } from "node:fs";
import { serveStatic } from "@hono/bun";
import type { Context, Hono } from "hono";

/** Serves the built web app from `root`, next to the API; does nothing when it isn't built. */
export function serveWeb(app: Hono<any, any, any>, root: string) {
  if (!existsSync(root)) return;
  // Vite's hashed files never change; everything else (index.html, sw.js, the manifest, icons)
  // is revalidated on every load, so a new service worker and app shell are found at once.
  const cacheControl = (path: string, c: Context) =>
    c.header("Cache-Control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  app.use("/*", serveStatic({ root, onFound: cacheControl }));
  // Single-page app: unknown paths get index.html so the client router takes over.
  // (`path` is joined onto `root`.) Unknown /api, /mcp, /ics and /.well-known paths stay 404s,
  // so OAuth discovery by MCP clients never mistakes the app's HTML for metadata. So do missing
  // /assets files: an old page asking for a chunk of a previous build must get an error, not
  // HTML that the browser would cache for a year as that chunk.
  const index = serveStatic({ root, path: "index.html", onFound: cacheControl });
  app.get("*", async (c, next) => {
    if (/^\/(api|mcp|ics|\.well-known|assets)(\/|$)/.test(c.req.path)) return c.notFound();
    return (await index(c, next)) ?? c.notFound();
  });
}
