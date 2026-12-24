import { mcp } from "@better-auth/mcp";
import { passkey } from "@better-auth/passkey";
import { schema, type Db } from "@travelog/domain/db";
import { APIError, betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { jwt } from "better-auth/plugins/jwt";
import { magicLink } from "better-auth/plugins/magic-link";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Config } from "../config.ts";
import type { Q } from "../services/core.ts";
import { acceptInvites, hasCoeditorAccess } from "../services/sharing.ts";
import { appLogin } from "./app-login.ts";
import type { SendMail } from "./mail.ts";
import type { ResolvePrincipal } from "./principal.ts";

/** Where the Vite dev server runs; trusted next to a localhost BASE_URL so `bun run dev` works. */
const DEV_WEB_ORIGIN = "http://localhost:5173";

export type AuthDeps = { db: Db; config: Config; sendMail: SendMail };

/**
 * OAuth scopes of an MCP grant. Every grant can read; the consent page lets the user add writing and,
 * separately, deleting (off by default). `offline_access` gives the client a refresh token.
 */
export const SCOPE = { read: "trips:read", write: "trips:write", delete: "trips:delete" } as const;
export const MCP_SCOPES = ["offline_access", SCOPE.read, SCOPE.write, SCOPE.delete];

/** The MCP endpoint's URL, which is also the resource its access tokens are bound to. */
export const mcpResource = (config: Pick<Config, "BASE_URL">) => `${new URL(config.BASE_URL).origin}/mcp`;

/**
 * OAuth for MCP needs https, or http on localhost. On a plain-http LAN address the app still runs,
 * but without MCP.
 */
/** The client's address as main.ts saw it; anything a client sends under this name is replaced. */
export const CLIENT_IP_HEADER = "x-travelog-client-ip";

export function mcpAvailable(config: Pick<Config, "BASE_URL">) {
  const { protocol, hostname } = new URL(config.BASE_URL);
  return protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/**
 * better-auth with passkeys and email magic links, mounted at /api/auth. It is also the OAuth 2.1
 * authorization server for MCP clients (dynamic client registration, PKCE, JWT access tokens bound
 * to /mcp); the web app's /oauth/consent page handles sign-in and consent for them.
 */
export function createAuth({ db, config, sendMail }: AuthDeps) {
  const base = new URL(config.BASE_URL);
  const origins = base.hostname === "localhost" ? [base.origin, DEV_WEB_ORIGIN] : [base.origin];
  const allowed = (email: string) => emailAllowed(db, config, email);

  return betterAuth({
    appName: "Travelog",
    baseURL: base.origin,
    basePath: "/api/auth",
    secret: config.AUTH_SECRET,
    trustedOrigins: origins,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        passkey: schema.passkey,
        oauthClient: schema.oauthClient,
        oauthResource: schema.oauthResource,
        oauthClientResource: schema.oauthClientResource,
        oauthRefreshToken: schema.oauthRefreshToken,
        oauthAccessToken: schema.oauthAccessToken,
        oauthConsent: schema.oauthConsent,
        oauthClientAssertion: schema.oauthClientAssertion,
        jwks: schema.jwks,
      },
    }),
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    // Behind a reverse proxy the app only sees http; BASE_URL says what the browser uses.
    advanced: {
      useSecureCookies: base.protocol === "https:",
      // main.ts sets this header from the socket (or the proxy's X-Forwarded-For); rate limits key on it.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    telemetry: { enabled: false },
    // better-auth's own default, but from our config, so a test can switch it on.
    rateLimit: { enabled: config.NODE_ENV === "production" },
    // Over HTTP the shortcut that signs in any email only exists in end-to-end test runs.
    disabledPaths: config.E2E ? [] : [E2E_LOGIN_PATH],
    user: {
      // Every way of creating a user passes here (magic link, test login); passkeys need a user first.
      validateUserInfo: ({ user }) =>
        allowed(String(user.email ?? ""))
          ? undefined
          : { error: "EMAIL_NOT_ALLOWED", errorDescription: NOT_ALLOWED },
    },
    databaseHooks: {
      session: {
        create: {
          // Every sign-in (magic link, passkey, test login) checks the email again.
          before: async (session) => {
            if (!userAllowed(db, config, session.userId)) {
              throw new APIError("FORBIDDEN", { code: "EMAIL_NOT_ALLOWED", message: NOT_ALLOWED });
            }
          },
          // Pending Co-editor invites for this email become memberships on every sign-in.
          after: async (session) => {
            const row = db
              .select({ email: schema.user.email })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .get();
            if (row) acceptInvites(db, session.userId, row.email);
          },
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: 15 * 60,
        sendMagicLink: async ({ email, url }) => {
          if (!allowed(email)) {
            throw new APIError("FORBIDDEN", { code: "EMAIL_NOT_ALLOWED", message: NOT_ALLOWED });
          }
          await sendMail({
            to: email,
            subject: "Sign in to Travelog",
            text: `Open this link to sign in to Travelog:\n\n${url}\n\nIt works once, for 15 minutes. If you didn't ask for it, ignore this email.`,
          });
        },
      }),
      passkey({
        rpID: base.hostname,
        rpName: "Travelog",
        origin: origins,
        authentication: {
          // better-auth doesn't keep when a passkey was last used; the settings page shows it.
          afterVerification: async ({ clientData }) => {
            db.update(schema.passkey)
              .set({ lastUsedAt: new Date() })
              .where(eq(schema.passkey.credentialID, clientData.id))
              .run();
          },
        },
      }),
      // Signs the MCP access tokens; the session JWT header is not needed.
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        // Without MCP (see mcpAvailable) the provider still needs a valid resource; /mcp isn't served.
        resource: mcpAvailable(config) ? mcpResource(config) : "http://localhost/mcp",
        loginPage: "/oauth/consent",
        consentPage: "/oauth/consent",
        scopes: MCP_SCOPES,
        clientRegistrationDefaultScopes: MCP_SCOPES,
        clientRegistrationAllowedScopes: MCP_SCOPES,
        // Claude and other MCP clients register themselves (RFC 7591); the user still has to consent.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Claude Code, Codex and Cursor register a loopback (http://127.0.0.1:PORT) or custom-scheme
        // redirect without saying `application_type`; such a client is native, not web.
        clientRegistrationDefaultApplicationType: "infer",
        // The default (5 a minute) locks out a client that retries with a changed registration.
        rateLimit: { register: { window: 60, max: 30 } },
        refreshTokenExpiresIn: 90 * 24 * 60 * 60,
        // Runs before every token is issued, refresh included: a user who lost access gets none.
        customTokenResponseFields: ({ user }) => {
          if (user && !allowed(user.email)) {
            throw new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: NOT_ALLOWED });
          }
          return {};
        },
      }),
      appLogin(),
      e2eLogin(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const NOT_ALLOWED = "This email can't sign in here.";

/**
 * May this email use Travelog? Anyone may while ALLOWED_EMAILS is empty (dev). Otherwise it must be
 * listed, have a pending Co-editor invite or be a Co-editor of some Trip. Checked when signing up or
 * in, on every request with a session, and when an MCP token is issued or used.
 */
export function emailAllowed(q: Q, config: Pick<Config, "ALLOWED_EMAILS">, email: string) {
  if (config.ALLOWED_EMAILS.length === 0) return true;
  return config.ALLOWED_EMAILS.includes(email.trim().toLowerCase()) || hasCoeditorAccess(q, email);
}

/** `emailAllowed` for a user id; false for an unknown user. */
export function userAllowed(q: Q, config: Pick<Config, "ALLOWED_EMAILS">, userId: string) {
  if (config.ALLOWED_EMAILS.length === 0) return true;
  const row = q
    .select({ email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .get();
  return row !== undefined && emailAllowed(q, config, row.email);
}

const E2E_LOGIN_PATH = "/e2e/login";

/**
 * Signs in by email without a mail round trip, creating the user if needed. Its own path is disabled
 * unless E2E=1; the app calls it for POST /api/test/login (Playwright) and POST /api/dev/login (DEV_LOGIN).
 */
function e2eLogin() {
  return {
    id: "e2e-login",
    endpoints: {
      e2eLogin: createAuthEndpoint(
        E2E_LOGIN_PATH,
        { method: "POST", body: z.object({ email: z.email(), name: z.string().optional() }) },
        async (ctx) => {
          const email = ctx.body.email.toLowerCase();
          const adapter = ctx.context.internalAdapter;
          const user =
            (await adapter.findUserByEmail(email))?.user ??
            (await adapter.createUser(
              { email, name: ctx.body.name ?? "", emailVerified: true },
              { method: "e2e-login" },
            ));
          const session = await adapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ id: user.id, email: user.email, name: user.name });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

/**
 * A signed-in person from the better-auth session cookie; null without a valid session, or once the
 * email may no longer use Travelog (taken off ALLOWED_EMAILS, no Co-editor access left).
 */
export function sessionPrincipal(auth: Auth, deps: { db: Db; config: Config }): ResolvePrincipal {
  return async (req) => {
    const found = await auth.api.getSession({ headers: req.headers });
    if (!found) return null;
    if (!emailAllowed(deps.db, deps.config, found.user.email)) {
      // Signed out everywhere, so better-auth's own endpoints stop taking the session too.
      deps.db.delete(schema.session).where(eq(schema.session.userId, found.user.id)).run();
      return null;
    }
    return {
      kind: "user",
      userId: found.user.id,
      name: found.user.name || found.user.email.split("@")[0]!,
      canWrite: true,
      canDelete: true,
    };
  };
}
