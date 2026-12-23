import { mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { serveStatic } from "@hono/bun";
import type { Context } from "hono";
import { openDb } from "@travelog/domain/db";
import { createApp } from "./app.ts";
import { CLIENT_IP_HEADER, createAuth, sessionPrincipal } from "./auth/auth.ts";
import { createSendMail } from "./auth/mail.ts";
import { loadConfig } from "./config.ts";
import { createIntegrations } from "./integrations/index.ts";
import { loadCities } from "./services/cities.ts";
import { cachedPlaces } from "./services/place-cache.ts";
import { scheduleUpkeep } from "./services/upkeep.ts";

const config = loadConfig();
mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });
const db = openDb(config.DATABASE_PATH, config.MIGRATIONS_DIR);
const auth = createAuth({ db, config, sendMail: createSendMail(config) });
const integrations = createIntegrations(config);
const app = createApp({
  db,
  config,
  auth,
  resolvePrincipal: sessionPrincipal(auth, { db, config }),
  integrations,
});
if (!config.GOOGLE_SERVER_API_KEY)
  console.log(
    "GOOGLE_SERVER_API_KEY not set: places, walking and driving times come from open data; transit times are estimates",
  );
if (config.BASE_URL.startsWith("https://")) {
  if (!config.SMTP_URL)
    console.warn("SMTP_URL not set: nobody gets a sign-in email, the links are only printed here.");
  if (!config.ALLOWED_EMAILS.length)
    console.warn("ALLOWED_EMAILS not set: anyone with an email address can sign in and make Trips.");
}
// Read the city list now, so the first suggestion doesn't wait for it.
try {
  loadCities(config.CITIES_PATH);
} catch (e) {
  console.error(`City suggestions are off: ${config.CITIES_PATH} didn't load`, e);
}
const stopUpkeep = scheduleUpkeep(db, integrations.places && cachedPlaces(db, integrations.places));

if (existsSync(config.WEB_DIST)) {
  // Vite's hashed files never change; everything else (index.html, sw.js, the manifest, icons)
  // is revalidated on every load, so a new service worker and app shell are found at once.
  const cacheControl = (path: string, c: Context) =>
    c.header("Cache-Control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  app.use("/*", serveStatic({ root: config.WEB_DIST, onFound: cacheControl }));
  // Single-page app: unknown paths get index.html so the client router takes over.
  // (`path` is joined onto `root`.) Unknown /api, /mcp, /ics and /.well-known paths stay 404s,
  // so OAuth discovery by MCP clients never mistakes the app's HTML for metadata. So do missing
  // /assets files: an old page asking for a chunk of a previous build must get an error, not
  // HTML that the browser would cache for a year as that chunk.
  const index = serveStatic({ root: config.WEB_DIST, path: "index.html", onFound: cacheControl });
  app.get("*", async (c, next) => {
    if (/^\/(api|mcp|ics|\.well-known|assets)(\/|$)/.test(c.req.path)) return c.notFound();
    return (await index(c, next)) ?? c.notFound();
  });
}

const server = Bun.serve({
  port: config.PORT,
  // Seconds: a file on its way to or from Paperless may stand still for longer than the default 10.
  idleTimeout: 60,
  fetch(req, srv) {
    // Our one proxy appends the address it saw: the last entry. Earlier ones come from the client.
    const forwarded = config.TRUST_PROXY
      ? req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()
      : undefined;
    const ip = forwarded || srv.requestIP(req)?.address;
    const headers = new Headers(req.headers);
    if (ip) headers.set(CLIENT_IP_HEADER, ip);
    else headers.delete(CLIENT_IP_HEADER);
    return app.fetch(new Request(req, { headers }));
  },
});
console.log(`travelog listening on ${server.url}`);

// k8s stops the pod with SIGTERM: finish open requests, close the database, exit.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    stopUpkeep();
    await server.stop();
    db.$client.close();
    process.exit(0);
  });
}
