import { openDb } from "@travelog/domain/db";
import { createApp } from "../src/app.ts";
import type { Principal } from "../src/auth/principal.ts";
import { loadConfig } from "../src/config.ts";

/**
 * A fresh app on an in-memory database: one per test keeps tests independent and fast.
 * Requests authenticate with the `x-test-user` header (a user id); `as(userId)` builds it.
 */
export function makeApp(
  env: Record<string, string> = {},
  principals: Record<string, Partial<Principal>> = {},
) {
  const db = openDb(":memory:");
  const config = loadConfig({ BASE_URL: "http://localhost:3000", ...env });
  const app = createApp({
    db,
    config,
    resolvePrincipal: async (req) => {
      const userId = req.headers.get("x-test-user");
      if (!userId) return null;
      return { kind: "user", userId, name: userId, canWrite: true, canDelete: true, ...principals[userId] };
    },
  });
  const as = (
    userId: string,
    init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {},
  ) => ({
    ...init,
    headers: { "content-type": "application/json", "x-test-user": userId, ...init.headers },
  });
  return { app, db, config, as };
}
