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
import { acceptInvites, isInvitedEmail } from "../services/sharing.ts";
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
  const allowed = (email: string) => isAllowed(config, email) || isInvitedEmail(db, email);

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
    // The E2E sign-in shortcut only exists in end-to-end test runs.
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
      passkey({ rpID: base.hostname, rpName: "Travelog", origin: origins }),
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
        refreshTokenExpiresIn: 90 * 24 * 60 * 60,
      }),
      e2eLogin(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const NOT_ALLOWED = "This email can't sign in here.";

/** With ALLOWED_EMAILS set, only those addresses may sign up or get a sign-in link. */
function isAllowed(config: Config, email: string) {
  return config.ALLOWED_EMAILS.length === 0 || config.ALLOWED_EMAILS.includes(email.trim().toLowerCase());
}

const E2E_LOGIN_PATH = "/e2e/login";

/**
 * Signs in by email without a mail round trip, creating the user if needed. Disabled unless E2E=1;
 * the app exposes it as POST /api/test/login for Playwright.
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

/** A signed-in person from the better-auth session cookie; null without a valid session. */
export function sessionPrincipal(auth: Auth): ResolvePrincipal {
  return async (req) => {
    const found = await auth.api.getSession({ headers: req.headers });
    if (!found) return null;
    return {
      kind: "user",
      userId: found.user.id,
      name: found.user.name || found.user.email.split("@")[0]!,
      canWrite: true,
      canDelete: true,
    };
  };
}
