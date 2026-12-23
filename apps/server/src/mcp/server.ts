import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { schema, type Db } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { type Auth, MCP_SCOPES, mcpResource, SCOPE, userAllowed } from "../auth/auth.ts";
import type { Principal } from "../auth/principal.ts";
import type { Config } from "../config.ts";
import { IntegrationError } from "../integrations/types.ts";
import { DomainError } from "../services/core.ts";
import { findIdempotent, storeIdempotent } from "../services/idempotency.ts";
import type { Documents } from "../services/documents.ts";
import { INSTRUCTIONS, type Tool, type ToolCtx, TOOLS } from "./tools.ts";

// The MCP server at /mcp: Streamable HTTP, stateless (a fresh server per request, JSON responses),
// behind an OAuth 2.1 bearer token from better-auth. The token's scopes decide which tools exist:
// trips:read for reading, trips:write for writing, trips:delete for deleting.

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
  clientId: string,
  tool: Tool,
  args: Record<string, unknown>,
): Promise<CallToolResult> {
  if (!allowed(tool, ctx.principal)) return failed(`This grant does not allow ${tool.access} tools`);
  const { idempotencyKey, ...rest } = args;
  const principal = `${ctx.principal.kind}:${ctx.principal.userId}`;
  const key =
    tool.access === "read" ? null : `${principal}:mcp:${clientId}:${tool.name}:${str(idempotencyKey)}`;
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
function buildServer(ctx: ToolCtx, clientId: string) {
  const server = new McpServer({ name: "travelog", version: "1.0.0" }, { instructions: INSTRUCTIONS });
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
      (args: Record<string, unknown>) => callTool(ctx, clientId, tool, args),
    );
  }
  return server;
}

/** The /mcp request handler: verifies the bearer token, then serves one JSON-RPC request. */
export function createMcpHandler(deps: { db: Db; config: Config; auth: Auth; documents: Documents | null }) {
  return requireMcpAuth(
    deps.auth,
    async (req, claims) => {
      // Tokens live up to an hour: someone who lost access in the meantime is refused at once.
      if (!userAllowed(deps.db, deps.config, str(claims.sub))) {
        return Response.json({ error: "This account can't use Travelog any more" }, { status: 403 });
      }
      const { db, documents } = deps;
      const ctx: ToolCtx = { db, documents, principal: agentPrincipal(db, claims) };
      const server = buildServer(ctx, str(claims.azp));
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
    },
    {
      resource: mcpResource(deps.config),
      requiredScopes: [SCOPE.read],
      // What an MCP client asks for when it first connects; the user narrows it on the consent page.
      challengeScopes: MCP_SCOPES,
    },
  );
}
