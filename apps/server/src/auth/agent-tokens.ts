import { schema, type Db } from "@travelog/domain/db";
import { and, desc, eq } from "drizzle-orm";
import type { Config } from "../config.ts";
import { userAllowed } from "./auth.ts";
import type { Principal } from "./principal.ts";

// Agent tokens: for an agent on a machine without a browser, which can't finish the OAuth sign-in
// (its redirect to 127.0.0.1 lands on another device). The person makes one in Settings and gives it
// to the agent as `Authorization: Bearer tlg_…`; it works on /mcp only, like an OAuth grant, with the
// same three levels: read, read and change, and deleting too.

const PREFIX = "tlg_";
export const AGENT_ACCESS = ["read", "write", "delete"] as const;
export type AgentAccess = (typeof AGENT_ACCESS)[number];

const DAY = 24 * 60 * 60 * 1000;
/** lastUsedAt is written at most this often, so a busy agent doesn't write on every call. */
const TOUCH_EVERY = 60 * 1000;

function hash(token: string) {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

function view(row: typeof schema.agentToken.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    start: row.start,
    access: (row.canDelete ? "delete" : row.canWrite ? "write" : "read") as AgentAccess,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

export type AgentTokenView = ReturnType<typeof view>;

/** A new token. The secret is in the answer only, never stored or shown again. */
export function createAgentToken(
  db: Db,
  userId: string,
  input: { name: string; access: AgentAccess; expiresInDays: number | null },
  now = new Date(),
) {
  const token = PREFIX + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const row = db
    .insert(schema.agentToken)
    .values({
      id: crypto.randomUUID(),
      userId,
      name: input.name,
      tokenHash: hash(token),
      start: token.slice(0, PREFIX.length + 4),
      canWrite: input.access !== "read",
      canDelete: input.access === "delete",
      createdAt: now,
      expiresAt: input.expiresInDays === null ? null : new Date(now.getTime() + input.expiresInDays * DAY),
    })
    .returning()
    .get();
  return { ...view(row), token };
}

/** A person's tokens, newest first, expired ones included so they can be cleared away. */
export function listAgentTokens(db: Db, userId: string) {
  return db
    .select()
    .from(schema.agentToken)
    .where(eq(schema.agentToken.userId, userId))
    .orderBy(desc(schema.agentToken.createdAt))
    .all()
    .map(view);
}

/** Deletes one of the person's tokens; false if there is none with that id. */
export function revokeAgentToken(db: Db, userId: string, id: string) {
  const { agentToken } = schema;
  const gone = db
    .delete(agentToken)
    .where(and(eq(agentToken.id, id), eq(agentToken.userId, userId)))
    .returning({ id: agentToken.id })
    .all();
  return gone.length > 0;
}

/** Does this bearer value look like one of ours (and not an OAuth JWT)? */
export const isAgentToken = (bearer: string) => bearer.startsWith(PREFIX);

/**
 * The agent behind a token: null if it is unknown or expired, "not allowed" if its person may no longer
 * use Travelog (the same check as for OAuth tokens). `clientKey` keeps its idempotency keys apart.
 */
export function agentTokenPrincipal(
  db: Db,
  config: Pick<Config, "ALLOWED_EMAILS">,
  bearer: string,
  now = new Date(),
): { principal: Principal; clientKey: string } | "not allowed" | null {
  const row = db
    .select()
    .from(schema.agentToken)
    .where(eq(schema.agentToken.tokenHash, hash(bearer)))
    .get();
  if (!row || (row.expiresAt && row.expiresAt <= now)) return null;
  if (!userAllowed(db, config, row.userId)) return "not allowed";
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= TOUCH_EVERY) {
    db.update(schema.agentToken).set({ lastUsedAt: now }).where(eq(schema.agentToken.id, row.id)).run();
  }
  return {
    principal: {
      kind: "agent",
      userId: row.userId,
      name: row.name,
      device: "mcp",
      canWrite: row.canWrite,
      canDelete: row.canDelete,
    },
    clientKey: `token:${row.id}`,
  };
}
