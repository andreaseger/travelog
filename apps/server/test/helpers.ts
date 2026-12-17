import { openDb } from "@travelog/domain/db";
import { createApp } from "../src/app.ts";
import { createAuth, sessionPrincipal } from "../src/auth/auth.ts";
import type { Mail } from "../src/auth/mail.ts";
import type { Principal } from "../src/auth/principal.ts";
import { loadConfig } from "../src/config.ts";

/**
 * A fresh app on an in-memory database: one per test keeps tests independent and fast.
 * Requests authenticate with the `x-test-user` header (a user id); `as(userId)` builds it.
 * Without the header the real session cookie counts. Sent mail lands in `outbox`.
 */
export function makeApp(
  env: Record<string, string> = {},
  principals: Record<string, Partial<Principal>> = {},
) {
  const db = openDb(":memory:");
  const config = loadConfig({ BASE_URL: "http://localhost:3000", ...env });
  const outbox: Mail[] = [];
  const auth = createAuth({ db, config, sendMail: async (mail) => void outbox.push(mail) });
  const fromSession = sessionPrincipal(auth);
  const app = createApp({
    db,
    config,
    auth,
    resolvePrincipal: async (req) => {
      const userId = req.headers.get("x-test-user");
      if (!userId) return fromSession(req);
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
  return { app, db, config, auth, outbox, as };
}
