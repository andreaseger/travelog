import { passkeyClient } from "@better-auth/passkey/client";
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** better-auth client for /api/auth: magic link, passkeys, session. */
export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [magicLinkClient(), passkeyClient()],
});

export type Session = typeof authClient.$Infer.Session;

/**
 * The current session, cached by TanStack Query. `data` is null when signed out.
 * Throws on network or server errors, so offline is not mistaken for signed out.
 */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async (): Promise<Session | null> => {
    const { data, error } = await authClient.getSession();
    if (error) throw new Error(error.message ?? `session check failed (${error.status})`);
    return data;
  },
  staleTime: 5 * 60_000,
});

export function useSession() {
  return useQuery(sessionQuery);
}

/** Call after signing in or out so guards and `useSession` see the change. */
export function refreshSession(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
}

/**
 * For a route's `beforeLoad`: sends signed-out visitors to /login?redirect=<here>.
 * When the server can't be reached it lets the route load, so the app keeps working offline.
 */
export async function requireSession({
  context,
  location,
}: {
  context: { queryClient: QueryClient };
  location: { href: string };
}) {
  let session: Session | null;
  try {
    session = await context.queryClient.ensureQueryData(sessionQuery);
  } catch {
    return { session: null };
  }
  if (!session) throw redirect({ to: "/login", search: { redirect: location.href } });
  return { session };
}

/** Only same-app paths are followed after sign-in, never another site. */
export function safeRedirect(target: unknown): string {
  return typeof target === "string" && /^\/(?![/\\])/.test(target) ? target : "/";
}
