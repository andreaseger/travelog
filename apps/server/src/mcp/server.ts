import { createHash } from "node:crypto";
import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { schema, type Db } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { agentTokenPrincipal, isAgentToken } from "../auth/agent-tokens.ts";
import { type Auth, MCP_SCOPES, mcpResource, SCOPE, userAllowed } from "../auth/auth.ts";
import type { Principal } from "../auth/principal.ts";
import type { Config } from "../config.ts";
import { IntegrationError, type Integrations } from "../integrations/types.ts";
import { loadCities } from "../services/cities.ts";
import { DomainError } from "../services/core.ts";
import { findIdempotent, storeIdempotent } from "../services/idempotency.ts";
import type { Documents } from "../services/documents.ts";
import { INSTRUCTIONS, type Tool, type ToolCtx, TOOLS } from "./tools.ts";

// The MCP server at /mcp: Streamable HTTP, stateless (a fresh server per request, JSON responses),
// behind an OAuth 2.1 bearer token from better-auth or an Agent token. The token's scopes decide which
// tools exist: trips:read for reading, trips:write for writing, trips:delete for deleting.

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** The agent behind a verified access token: the user who granted it, named after the client. */
export function agentPrincipal(db: Db, claims: Record<string, unknown>): Principal {
  const scopes = new Set(str(claims.scope).split(" "));
  const clientId = str(claims.azp);
  const client = db
    .select({ name: schema.oauthClient.name })
    .from(schema.oauthClient)
    .where(eq(schema.oauthClient.clientId, clientId))
    .get();
  return {
    kind: "agent",
    userId: str(claims.sub),
    name: client?.name || "Agent",
    device: "mcp",
    canWrite: scopes.has(SCOPE.write),
    canDelete: scopes.has(SCOPE.delete),
  };
}

function allowed(tool: Tool, principal: Principal) {
  if (tool.access === "write") return principal.canWrite;
  if (tool.access === "delete") return principal.canDelete;
  return true;
}

/** Pictures are for people (ADR 0011): to an agent they are only long addresses. */
const withoutPictures = (key: string, value: unknown) => (key === "picture" ? undefined : value);

const ok = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value ?? { ok: true }, withoutPictures) }],
});
const failed = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: "text", text: message }],
});

/** The same arguments give the same text, whatever order their keys came in. */
function argsHash(args: unknown) {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
          )
        : value;
  return createHash("sha256")
    .update(JSON.stringify(sorted(args)))
    .digest("base64url");
}

/** A write's answer as stored under its key, with what it was asked so a reused key is noticed. */
type Stored = { args: string; result: unknown };
const isStored = (body: unknown): body is Stored =>
  !!body && typeof body === "object" && "args" in body && "result" in body;

const reused = () =>
  failed("This idempotencyKey was used for a different call. Use a new key for a new change.");

/** Writes running now, by key: a retry that comes before the first has finished waits for it. */
const running = new Map<string, { args: string; done: Promise<CallToolResult> }>();

/** Runs a tool; writes go through the shared idempotency store, keyed by agent, client and tool. */
async function callTool(
  ctx: ToolCtx,
  clientKey: string,
  tool: Tool,
  args: Record<string, unknown>,
): Promise<CallToolResult> {
  if (!allowed(tool, ctx.principal)) return failed(`This grant does not allow ${tool.access} tools`);
  const { idempotencyKey, ...rest } = args;
  if (tool.access === "read") return attempt(() => tool.run(ctx, rest));

  const principal = `${ctx.principal.kind}:${ctx.principal.userId}`;
  const key = `${principal}:mcp:${clientKey}:${tool.name}:${str(idempotencyKey)}`;
  const hash = argsHash(rest);
  const now = running.get(key);
  if (now) return now.args === hash ? now.done : reused();
  const stored = findIdempotent(ctx.db, key)?.body;
  if (stored !== undefined) {
    if (!isStored(stored)) return ok(stored);
    return stored.args === hash ? ok(stored.result) : reused();
  }
  const done = attempt(async () => {
    const result = (await tool.run(ctx, rest)) ?? null;
    storeIdempotent(ctx.db, { key, principal, status: 200, body: { args: hash, result } satisfies Stored });
    return result;
  });
  running.set(key, { args: hash, done });
  try {
    return await done;
  } finally {
    running.delete(key);
  }
}

/** A tool's answer, or what went wrong in words an agent can act on; nothing of the database leaks. */
async function attempt(run: () => unknown): Promise<CallToolResult> {
  try {
    return ok(await run());
  } catch (err) {
    if (err instanceof DomainError || err instanceof IntegrationError) return failed(err.message);
    const text = `${String(err)} ${String((err as Error)?.cause)}`;
    if (/UNIQUE constraint failed/.test(text)) return failed("Already exists (an id you sent is taken)");
    if (/FOREIGN KEY constraint failed/.test(text)) return failed("Something it refers to no longer exists");
    console.error(err);
    return failed("Something went wrong on the server; nothing was changed");
  }
}

/** A server with the tools this principal may use. Hidden tools can't be called either. */
function buildServer(ctx: ToolCtx, clientKey: string, version: string) {
  const server = new McpServer({ name: "travelog", version }, { instructions: INSTRUCTIONS });
  for (const tool of TOOLS) {
    if (!allowed(tool, ctx.principal) || (tool.documents && !ctx.documents)) continue;
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: {
          title: tool.title,
          readOnlyHint: tool.access === "read",
          destructiveHint: tool.access !== "read" && !tool.additive,
          idempotentHint: true,
          openWorldHint: !!tool.openWorld,
        },
      },
      (args: Record<string, unknown>) => callTool(ctx, clientKey, tool, args),
    );
  }
  return server;
}

const noLongerAllowed = () =>
  Response.json({ error: "This account can't use Travelog any more" }, { status: 403 });

/** Serves one JSON-RPC request with the tools this principal may use. */
async function serve(ctx: ToolCtx, clientKey: string, req: Request, version: string) {
  const server = buildServer(ctx, clientKey, version);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await server.close();
  }
}

/**
 * The /mcp request handler: an Agent token made in Settings (agent-tokens.ts), or else an OAuth
 * access token, which it verifies before serving the request.
 */
export function createMcpHandler(deps: {
  db: Db;
  config: Config;
  auth: Auth;
  documents: Documents | null;
  integrations: Integrations;
}) {
  const { db, documents, integrations, config } = deps;
  const answer = (principal: Principal, clientKey: string, req: Request) =>
    serve(
      { db, documents, integrations, cities: () => loadCities(config.CITIES_PATH), principal },
      clientKey,
      req,
      config.TRAVELOG_VERSION,
    );
  const oauth = requireMcpAuth(
    deps.auth,
    async (req, claims) => {
      // Tokens live up to an hour: someone who lost access in the meantime is refused at once.
      if (!userAllowed(db, deps.config, str(claims.sub))) return noLongerAllowed();
      return answer(agentPrincipal(db, claims), str(claims.azp), req);
    },
    {
      resource: mcpResource(deps.config),
      requiredScopes: [SCOPE.read],
      // What an MCP client asks for when it first connects; the user narrows it on the consent page.
      challengeScopes: MCP_SCOPES,
    },
  );
  return async (req: Request) => {
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    if (bearer && isAgentToken(bearer)) {
      const found = agentTokenPrincipal(db, deps.config, bearer);
      if (found === "not allowed") return noLongerAllowed();
      // An unknown, expired or revoked token gets the same answer as a bad OAuth token.
      if (found) return answer(found.principal, found.clientKey, req);
    }
    return oauth(req);
  };
}
