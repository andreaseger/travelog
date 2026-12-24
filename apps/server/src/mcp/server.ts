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

const ok = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value ?? { ok: true }) }],
});
const failed = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: "text", text: message }],
});

/** Runs a tool; writes go through the shared idempotency store, keyed by agent, client and tool. */
async function callTool(
  ctx: ToolCtx,
  clientKey: string,
  tool: Tool,
  args: Record<string, unknown>,
): Promise<CallToolResult> {
  if (!allowed(tool, ctx.principal)) return failed(`This grant does not allow ${tool.access} tools`);
  const { idempotencyKey, ...rest } = args;
  const principal = `${ctx.principal.kind}:${ctx.principal.userId}`;
  const key =
    tool.access === "read" ? null : `${principal}:mcp:${clientKey}:${tool.name}:${str(idempotencyKey)}`;
  if (key) {
    const stored = findIdempotent(ctx.db, key);
    if (stored) return ok(stored.body);
  }
  try {
    const result = (await tool.run(ctx, rest)) ?? null;
    if (key) storeIdempotent(ctx.db, { key, principal, status: 200, body: result });
    return ok(result);
  } catch (err) {
    if (err instanceof DomainError || err instanceof IntegrationError) return failed(err.message);
    if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
      return failed("Already exists (an id you sent is taken)");
    }
    throw err;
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
          destructiveHint: tool.access === "delete",
          idempotentHint: true,
          openWorldHint: false,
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
