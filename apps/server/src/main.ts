import { mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { serveStatic } from "@hono/bun";
import { openDb } from "@travelog/domain/db";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });
mkdirSync(config.ATTACHMENTS_DIR, { recursive: true });
const db = openDb(config.DATABASE_PATH, config.MIGRATIONS_DIR);
// Replaced by the real session lookup once login exists.
const app = createApp({ db, config, resolvePrincipal: async () => null });

if (existsSync(config.WEB_DIST)) {
  app.use("/*", serveStatic({ root: config.WEB_DIST }));
  // Single-page app: unknown paths get index.html so the client router takes over.
  app.get("*", serveStatic({ path: `${config.WEB_DIST}/index.html` }));
}

const server = Bun.serve({ port: config.PORT, fetch: app.fetch });
console.log(`travelog listening on ${server.url}`);

// k8s stops the pod with SIGTERM: finish open requests, close the database, exit.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    await server.stop();
    db.$client.close();
    process.exit(0);
  });
}
