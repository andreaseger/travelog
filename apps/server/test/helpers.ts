import { openDb } from "@travelog/domain/db";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

/** A fresh app on an in-memory database: one per test keeps tests independent and fast. */
export function makeApp(env: Record<string, string> = {}) {
  const db = openDb(":memory:");
  const config = loadConfig({ BASE_URL: "http://localhost:3000", ...env });
  const app = createApp({ db, config });
  return { app, db, config };
}
