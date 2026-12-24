import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useToast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";
import { authClient, deviceName, refreshSession } from "../lib/auth.ts";
import { send } from "./route.ts";

// The signed-in person's own things: name, passkeys and the devices signed in. better-auth makes
// the changes and checks whose they are.

export type Passkey = InferResponseType<typeof api.api.me.passkeys.$get, 200>[number];

// Under "live", so never kept offline: the lists are only of use with the server at hand.
export const passkeysQuery = queryOptions({
  queryKey: ["live", "passkeys"],
  queryFn: () => send(api.api.me.passkeys.$get()),
});

type Answer<T> = { data: T | null; error: { message?: string; code?: string; status: number } | null };

/** A passkey can only be added within a day of signing in, so a session left open can't add one. */
export class SignInAgain extends Error {}

const messages: Record<string, string> = {
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: "This device already has a passkey for Travelog",
  ERROR_CEREMONY_ABORTED: "No passkey was added",
};

/** better-auth answers with `{ error }` instead of throwing. */
async function answered<T>(answer: Promise<Answer<T>>): Promise<T> {
  const { data, error } = await answer;
  if (error?.code === "SESSION_NOT_FRESH") throw new SignInAgain("Sign in again to add a passkey");
  if (error) throw new Error(messages[error.code ?? ""] ?? (error.message || "That didn't work. Try again."));
  return data as T;
}

export const devicesQuery = queryOptions({
  queryKey: ["live", "devices"],
  queryFn: () => send(api.api.me.devices.$get()),
});

export type AgentToken = InferResponseType<(typeof api.api.me)["agent-tokens"]["$get"], 200>[number];
export type AgentAccess = AgentToken["access"];

/** Agent tokens for MCP, without their secrets. */
export const agentTokensQuery = queryOptions({
  queryKey: ["live", "agent-tokens"],
  queryFn: () => send(api.api.me["agent-tokens"].$get()),
});

/** Making and revoking Agent tokens. A new token's secret is only in the answer to making it. */
export function useAgentTokenMutations() {
  const client = useQueryClient();
  const toast = useToast();
  const refresh = () => client.invalidateQueries({ queryKey: agentTokensQuery.queryKey });
  const onError = (error: Error) => toast.show({ message: error.message });
  return {
    make: useMutation({
      mutationFn: (json: { name: string; access: AgentAccess; expiresInDays: number | null }) =>
        send(api.api.me["agent-tokens"].$post({ json })),
      onError,
      onSettled: refresh,
    }),
    revoke: useMutation({
      mutationFn: (id: string) => send(api.api.me["agent-tokens"][":id"].$delete({ param: { id } })),
      onSuccess: () => toast.show({ message: "Token revoked" }),
      onError,
      onSettled: refresh,
    }),
  };
}

export function useAccountMutations() {
  const client = useQueryClient();
  const toast = useToast();
  const useAction = <V>(run: (vars: V) => Promise<unknown>, after: () => Promise<unknown>, done?: string) =>
    useMutation({
      mutationFn: run,
      onSuccess: () => done && toast.show({ message: done }),
      onError: (error: Error) => {
        if (!(error instanceof SignInAgain)) toast.show({ message: error.message });
      },
      onSettled: after,
    });
  const passkeys = () => client.invalidateQueries({ queryKey: passkeysQuery.queryKey });
  const devices = () => client.invalidateQueries({ queryKey: devicesQuery.queryKey });
  return {
    rename: useAction(
      (name: string) => answered(authClient.updateUser({ name })),
      () => refreshSession(client),
      "Name saved",
    ),
    addPasskey: useAction(
      () => answered(authClient.passkey.addPasskey({ name: deviceName() }) as Promise<Answer<unknown>>),
      passkeys,
    ),
    renamePasskey: useAction(
      (vars: { id: string; name: string }) => answered(authClient.passkey.updatePasskey(vars)),
      passkeys,
    ),
    removePasskey: useAction((id: string) => answered(authClient.passkey.deletePasskey({ id })), passkeys),
    /** Signing in once more, to be allowed to add a passkey. */
    confirmWithPasskey: useAction(
      () => answered(authClient.signIn.passkey() as Promise<Answer<unknown>>),
      () => Promise.all([refreshSession(client), devices()]),
    ),
    sendSignInLink: useAction(
      (email: string) => {
        const callbackURL = `${window.location.origin}/settings`;
        return answered(
          authClient.signIn.magicLink({
            email,
            callbackURL,
            errorCallbackURL: `${window.location.origin}/login`,
          }) as Promise<Answer<unknown>>,
        );
      },
      async () => {},
    ),
    signOutDevice: useAction(
      (id: string) => send(api.api.me.devices[":id"].$delete({ param: { id } })),
      devices,
    ),
  };
}
