import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { makeApp } from "./helpers.ts";

const ORIGIN = "http://localhost:3000";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
export const ALL_SCOPES = "offline_access trips:read trips:write trips:delete";

type App = ReturnType<typeof makeApp>;

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** Signs in through the E2E shortcut (needs E2E=1) and returns the user id and session cookie. */
export async function signIn(t: App, email: string, name?: string) {
  const res = await t.app.request("/api/test/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, name }),
  });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const { id } = (await res.json()) as { id: string };
  return { userId: id, cookie };
}

/**
 * The whole OAuth 2.1 flow an MCP client like Claude goes through, in process: dynamic client
 * registration, authorize with PKCE and the /mcp resource, the consent page's POST (granting
 * `granted` out of `requested`), and the code exchange. Returns the access token.
 */
export async function connectAgent(
  t: App,
  cookie: string,
  granted: string,
  clientName = "Claude",
  redirect = REDIRECT,
  requested = ALL_SCOPES,
) {
  const json = (body: unknown, auth = true) => ({
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...(auth ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  // Claude registers without a session, before the user signs in.
  const reg = await t.app.request(
    "/api/auth/oauth2/register",
    json(
      {
        client_name: clientName,
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      false,
    ),
  );
  if (reg.status >= 300) throw new Error(`register: ${reg.status} ${await reg.text()}`);
  const { client_id } = (await reg.json()) as { client_id: string };

  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: redirect,
    scope: requested,
    state: "state-1",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: `${ORIGIN}/mcp`,
  });
  const authorize = await t.app.request(`/api/auth/oauth2/authorize?${query}`, { headers: { cookie } });
  const consentPage = new URL(authorize.headers.get("location") ?? "", ORIGIN);
  if (consentPage.pathname !== "/oauth/consent") {
    throw new Error(`authorize: ${authorize.status} ${consentPage} ${await authorize.text()}`);
  }

  const consent = await t.app.request(
    "/api/auth/oauth2/consent",
    json({ accept: true, scope: granted, oauth_query: consentPage.search.slice(1) }),
  );
  const { url } = (await consent.json()) as { url: string };
  const code = new URL(url).searchParams.get("code");
  if (!code) throw new Error(`consent: ${consent.status} ${url}`);

  const token = await t.app.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
      client_id,
      code_verifier: verifier,
      resource: `${ORIGIN}/mcp`,
    }),
  });
  const body = (await token.json()) as { access_token: string; refresh_token?: string; scope: string };
  if (!body.access_token) throw new Error(`token: ${token.status} ${JSON.stringify(body)}`);
  return { ...body, clientId: client_id, consentPage };
}

/** The official MCP SDK client, talking to /mcp through the app in process. */
export async function mcpClient(t: App, accessToken: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
    fetch: async (url, init) => t.app.request(String(url), init),
    requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(transport);
  return client;
}
