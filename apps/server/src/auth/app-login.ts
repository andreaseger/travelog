import { createHash, randomBytes } from "node:crypto";
import { APIError, type BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

/** Long enough for the browser to hand over to the app; a code is never typed. */
const CODE_MS = 2 * 60 * 1000;

/** 32 bytes in base64url, as both the code, the verifier and its SHA-256 are. */
const Token = z.string().regex(/^[\w-]{43}$/);

const identifierOf = (code: string) => `app-login:${sha256(code)}`;
const sha256 = (text: string) => createHash("sha256").update(text).digest("base64url");

/**
 * Signs in the Android app through the browser, so it needs no sign-in form of its own and every way
 * the web app has (passkey, link by email) works. As in OAuth with PKCE:
 *
 * 1. The app makes a random verifier and opens /login/app?challenge=<its SHA-256> in the browser.
 * 2. Signed in there, the user confirms, and `POST /app/code` gives a code that works once.
 * 3. The browser opens travelog://signed-in?code=…, and the app trades code and verifier for a session
 *    of its own with `POST /app/session`. Another app that catches the link has no verifier.
 */
export function appLogin() {
  return {
    id: "app-login",
    endpoints: {
      createAppCode: createAuthEndpoint(
        "/app/code",
        { method: "POST", body: z.object({ challenge: Token }), use: [sessionMiddleware] },
        async (ctx) => {
          const code = randomBytes(32).toString("base64url");
          await ctx.context.internalAdapter.createVerificationValue({
            identifier: identifierOf(code),
            value: JSON.stringify({ userId: ctx.context.session.user.id, challenge: ctx.body.challenge }),
            expiresAt: new Date(Date.now() + CODE_MS),
          });
          return ctx.json({ code });
        },
      ),
      createAppSession: createAuthEndpoint(
        "/app/session",
        { method: "POST", body: z.object({ code: Token, verifier: Token }) },
        async (ctx) => {
          const adapter = ctx.context.internalAdapter;
          const refused = () =>
            new APIError("BAD_REQUEST", {
              code: "INVALID_CODE",
              message: "This sign-in has expired. Start again in the app.",
            });
          // Gone after the first try, whether or not the verifier fits.
          const stored = await adapter.consumeVerificationValue(identifierOf(ctx.body.code));
          if (!stored || stored.expiresAt < new Date()) throw refused();
          const { userId, challenge } = JSON.parse(stored.value) as { userId: string; challenge: string };
          if (sha256(ctx.body.verifier) !== challenge) throw refused();
          const user = await adapter.findUserById(userId);
          if (!user) throw refused();
          const session = await adapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ id: user.id, email: user.email, name: user.name });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
