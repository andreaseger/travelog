import { openDb } from "@travelog/domain/db";
import { createApp } from "../src/app.ts";
import { createAuth, sessionPrincipal } from "../src/auth/auth.ts";
import type { Mail } from "../src/auth/mail.ts";
import type { Principal } from "../src/auth/principal.ts";
import { loadConfig } from "../src/config.ts";
import type { Integrations } from "../src/integrations/types.ts";

/**
 * A fresh app on an in-memory database: one per test keeps tests independent and fast.
 * Requests authenticate with the `x-test-user` header (a user id); `as(userId)` builds it.
 * Without the header the real session cookie counts. Sent mail lands in `outbox`.
 */
export function makeApp(
  env: Record<string, string> = {},
  principals: Record<string, Partial<Principal>> = {},
  integrations: Partial<Integrations> = {},
  /** Another server on a database that is there already. */
  db = openDb(":memory:"),
) {
  const config = loadConfig({ BASE_URL: "http://localhost:3000", ...env });
  const outbox: Mail[] = [];
  const auth = createAuth({ db, config, sendMail: async (mail) => void outbox.push(mail) });
  const fromSession = sessionPrincipal(auth, { db, config });
  const app = createApp({
    db,
    config,
    auth,
    // No outside service unless a test passes a fake; fetching anything else fails the test.
    integrations: { fetch: noNetwork, ...integrations },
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
  /** JSON request as a user; returns the status and the parsed body (null for 204). */
  const call = async <T = any>(
    userId: string,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: T }> => {
    const res = await app.request(
      `/api${path}`,
      as(userId, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    );
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { app, db, config, auth, outbox, as, call };
}

const noNetwork = (async (input: RequestInfo | URL) => {
  throw new Error(`Tests must not use the network: ${input instanceof Request ? input.url : input}`);
}) as unknown as typeof fetch;
