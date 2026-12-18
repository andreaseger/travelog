import { useMemo } from "react";
import {
  useMutation,
  useMutationState,
  type MutateOptions,
  type Mutation,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query";
import { isNetworkError, statusOf } from "./connectivity.ts";
import { queryClient } from "./queryClient.ts";

// Writes that work offline (decision 35: done/skipped, saving to the Inbox, reordering today).
//
// A write made offline waits in TanStack Query's mutation cache, which is persisted with the
// query cache, and is sent once the server can be reached, in the order the user acted (one
// scope for all of them). Each carries an Idempotency-Key made when the user acted, so a retry
// of a write that did arrive is never applied twice.
//
// Pattern:
//   1. Define the request once, at module level, with everything it needs in its variables:
//        const reorder = defineOfflineMutation("day.reorder", {
//          mutationFn: ({ tripId, date, ids }: Reorder, init) =>
//            send(await dayApi.order.$put({ param: { tripId, date }, json: { ids } }, init)),
//          describe: ({ date }) => `New order for ${date}`,
//          onSettled: (client, { tripId, date }) => client.invalidateQueries({ queryKey: [...] }),
//        });
//      `init` carries the Idempotency-Key header: pass it as the Hono client's second argument.
//      `onSettled` also runs for writes resumed after a reload, when no screen is listening.
//   2. In the hook, `useMutation({ mutationFn, ...callbacks })` becomes
//        useOfflineMutation(reorder, { tripId }, { ...callbacks })
//      The second argument binds variables, so screens keep calling `mutate({ date, ids })`.
//      Callbacks (optimistic onMutate, rollback onError) receive the full variables.
//   3. The module must be imported before the cache is restored: see `data/offlineWrites.ts`.
//   4. Optionally, `touches: (vars) => [ids]` names what the write changes (Day Plan entry ids),
//      so rows can show "waiting" while it is queued: `useWaitingIds()` (decision 70).

const SCOPE = "offline";

type Init = { headers: { "Idempotency-Key": string } };

/** What the mutation cache holds: the user's input and the key made when they acted. */
export type Queued<V> = { input: V; idempotencyKey: string };

export type OfflineMutation<V, D> = {
  mutationKey: readonly [typeof SCOPE, string];
  /** @internal Only for types. */
  _types?: { variables: V; data: D };
};

const descriptions = new Map<string, (vars: never) => string>();
const touchers = new Map<string, (vars: never) => readonly string[]>();
const replacers = new Map<string, (newer: never, older: never) => boolean>();

/**
 * Network failures retry until they get through (paused while offline); server errors three times.
 * Refusals (4xx) stop at once. A 401 stops too, but only means the session ended: the write stays
 * queued until the user signs in again (`isSignedOut`, `resendAfterSignIn`).
 */
function retryPolicy(failureCount: number, error: unknown) {
  if (isNetworkError(error)) return true;
  const status = statusOf(error);
  if (status !== undefined && status < 500) return false;
  return failureCount < 3;
}

/** A write that got 401: the session ended, the write itself was fine. */
const isSignedOut = (error: unknown) => statusOf(error) === 401;

/** Registers a write that can be queued offline. Call at module level. */
export function defineOfflineMutation<V, D>(
  name: string,
  options: {
    mutationFn: (vars: V, init: Init) => Promise<D>;
    /** What the write was, for the list of writes the server refused: "Save … to the Inbox". */
    describe: (vars: V) => string;
    /** Refreshes what the write touched, once the server has answered (or refused). */
    onSettled?: (client: QueryClient, vars: V) => unknown;
    /** The ids of what the write changes, marked "waiting" while it is queued. */
    touches?: (vars: V) => readonly string[];
    /**
     * Whether a later write of this kind makes an earlier one pointless (a new order for the same
     * day). A failed write that a later one replaced is dropped instead of retried, so it can't
     * undo the later one.
     */
    replaces?: (newer: V, older: V) => boolean;
  },
): OfflineMutation<V, D> {
  const mutationKey = [SCOPE, name] as const;
  descriptions.set(name, options.describe as (vars: never) => string);
  if (options.touches) touchers.set(name, options.touches as (vars: never) => readonly string[]);
  if (options.replaces) replacers.set(name, options.replaces as (newer: never, older: never) => boolean);
  queryClient.setMutationDefaults(mutationKey, {
    mutationFn: ({ input, idempotencyKey }: Queued<V>) =>
      options.mutationFn(input, { headers: { "Idempotency-Key": idempotencyKey } }),
    scope: { id: SCOPE },
    retry: retryPolicy,
    retryDelay: (failures) => Math.min(1000 * 2 ** (failures - 1), 30_000),
    // Kept until sent or discarded, also when no screen shows it any more.
    gcTime: Infinity,
    onSettled: (_data, _error, queued: Queued<V>) => options.onSettled?.(queryClient, queued.input),
  });
  return { mutationKey };
}

type Callbacks<V, D, C> = Pick<
  UseMutationOptions<D, Error, V, C>,
  "onMutate" | "onError" | "onSuccess" | "onSettled"
>;

export type OfflineMutationResult<I, V, D, C> = Omit<
  UseMutationResult<D, Error, Queued<V>, C>,
  "mutate" | "mutateAsync" | "variables"
> & {
  mutate: (input: I, options?: MutateOptions<D, Error, V, C>) => void;
  mutateAsync: (input: I, options?: MutateOptions<D, Error, V, C>) => Promise<D>;
  variables: V | undefined;
};

/**
 * `useMutation` for a write defined with `defineOfflineMutation`. `bound` fills in variables the
 * hook knows (usually `{ tripId }`); callers pass the rest.
 */
export function useOfflineMutation<V extends object, D, C = unknown, B extends Partial<V> = Partial<V>>(
  def: OfflineMutation<V, D>,
  bound: B,
  callbacks: Callbacks<V, D, C> = {},
): OfflineMutationResult<Omit<V, keyof B>, V, D, C> {
  const { onMutate, onError, onSuccess, onSettled } = callbacks;
  const defaults = queryClient.getMutationDefaults(def.mutationKey);
  const mutation = useMutation<D, Error, Queued<V>, C>({
    mutationKey: def.mutationKey,
    onMutate: onMutate && ((q, context) => onMutate(q.input, context)),
    // A write refused for want of a session is still queued: keep what it shows (no rollback).
    onError:
      onError &&
      ((error, q, result, context) =>
        isSignedOut(error) ? undefined : onError(error, q.input, result, context)),
    onSuccess: onSuccess && ((data, q, result, context) => onSuccess(data, q.input, result, context)),
    onSettled: async (data, error, q, result, context) => {
      await defaults.onSettled?.(data, error, q, result, context);
      await onSettled?.(data, error, q.input, result, context);
    },
  });
  const queue = (input: Omit<V, keyof B>): Queued<V> => ({
    input: { ...bound, ...input } as unknown as V,
    idempotencyKey: crypto.randomUUID(),
  });
  return {
    ...mutation,
    mutate: (input, options) => mutation.mutate(queue(input), unwrap(options)),
    mutateAsync: (input, options) => mutation.mutateAsync(queue(input), unwrap(options)),
    variables: mutation.variables?.input,
  };
}

/** Per-call callbacks see the user's input, like the hook's. */
function unwrap<V, D, C>(options?: MutateOptions<D, Error, V, C>): MutateOptions<D, Error, Queued<V>, C> {
  if (!options) return {};
  const { onError, onSuccess, onSettled } = options;
  return {
    onError:
      onError &&
      ((error, q, result, context) =>
        isSignedOut(error) ? undefined : onError(error, q.input, result, context)),
    onSuccess: onSuccess && ((data, q, result, context) => onSuccess(data, q.input, result, context)),
    onSettled:
      onSettled && ((data, error, q, result, context) => onSettled(data, error, q.input, result, context)),
  };
}

/** One write the server refused, or that kept failing; it stays until retried or discarded. */
export type FailedWrite = {
  id: number;
  description: string;
  /** The HTTP status, or undefined when the server never answered. */
  status: number | undefined;
  /** Refused writes (4xx) would be refused again; only server errors are worth retrying. */
  retryable: boolean;
};

/**
 * `waiting`: not sent yet. `signedOut`: refused because the session ended, sent again after
 * signing in (they are not in `failed`). `failed`: refused, or kept failing; the user decides.
 */
export type QueuedWrites = { waiting: number; signedOut: number; failed: FailedWrite[] };

const nameOf = (mutation: Mutation) => (mutation.options.mutationKey?.[1] as string | undefined) ?? "";
const inputOf = (mutation: Mutation) => (mutation.state.variables as Queued<never> | undefined)?.input;

function describe(mutation: Mutation) {
  const name = nameOf(mutation);
  const input = inputOf(mutation);
  return input === undefined ? name : (descriptions.get(name)?.(input) ?? name);
}

/** A later write of the same kind that went through, or is queued to, and replaces this one. */
function replacedBy(mutation: Mutation): Mutation | undefined {
  const name = nameOf(mutation);
  const replaces = replacers.get(name);
  const input = inputOf(mutation);
  if (!replaces || input === undefined) return undefined;
  return queryClient
    .getMutationCache()
    .findAll({ mutationKey: [SCOPE, name] })
    .find((later) => {
      const laterInput = inputOf(later);
      return (
        later !== mutation &&
        (later.state.status === "success" || later.state.status === "pending") &&
        later.state.submittedAt > mutation.state.submittedAt &&
        laterInput !== undefined &&
        replaces(laterInput, input)
      );
    });
}

/**
 * Which writes the offline copy keeps: the queued and failed ones, and a write that went through
 * while an earlier one it replaces is still failed (so a retry after a reload still knows).
 */
export function shouldPersistWrite(mutation: Mutation): boolean {
  if (mutation.options.scope?.id !== SCOPE) return false;
  const { status } = mutation.state;
  if (status === "pending" || status === "error") return true;
  if (status !== "success" || !replacers.has(nameOf(mutation))) return false;
  return queryClient
    .getMutationCache()
    .findAll({ mutationKey: mutation.options.mutationKey, status: "error" })
    .some((failed) => replacedBy(failed) === mutation);
}

/**
 * What queued writes change and the server doesn't have yet: the `touches` ids of every write
 * that is paused (offline, or waiting for the one before it). Rows show these as "waiting".
 */
export function useWaitingIds(): ReadonlySet<string> {
  const touched = useMutationState({
    filters: {
      mutationKey: [SCOPE],
      predicate: (m) => m.state.isPaused || (m.state.status === "error" && isSignedOut(m.state.error)),
    },
    select: (m) => {
      const name = (m.options.mutationKey?.[1] as string | undefined) ?? "";
      const input = (m.state.variables as Queued<never> | undefined)?.input;
      return input === undefined ? [] : (touchers.get(name)?.(input) ?? []);
    },
  });
  return useMemo(() => new Set(touched.flat()), [touched]);
}

/** The queued writes: how many wait to be sent, and which failed for good. */
export function useQueuedWrites(): QueuedWrites {
  const states = useMutationState({
    filters: { mutationKey: [SCOPE] },
    select: (m) => ({
      id: m.mutationId,
      status: m.state.status,
      error: m.state.error,
      description: m.state.status === "error" ? describe(m) : "",
    }),
  });
  const errors = states.filter((s) => s.status === "error");
  const failed = errors
    .filter((s) => !isSignedOut(s.error))
    .map((s): FailedWrite => {
      const status = statusOf(s.error);
      return {
        id: s.id,
        description: s.description,
        status,
        retryable: status === undefined || status >= 500,
      };
    });
  return {
    waiting: states.filter((s) => s.status === "pending").length,
    signedOut: errors.length - failed.length,
    failed,
  };
}

function findMutation(id: number) {
  return queryClient
    .getMutationCache()
    .getAll()
    .find((m) => m.mutationId === id);
}

/** Drops a failed write, and refreshes the Trip so changes shown ahead of the server go away. */
export function discardWrite(id: number) {
  const mutation = findMutation(id);
  if (!mutation) return;
  queryClient.getMutationCache().remove(mutation);
  void queryClient.invalidateQueries({ queryKey: ["trip"] });
}

/**
 * Sends a failed write again with the same Idempotency-Key, at the end of the queue. A write that
 * a later one replaced (an older order for a day that has a newer one) is dropped instead, and
 * its description returned, so the screen can say so.
 */
export function retryWrite(id: number): { dropped: string } | undefined {
  const mutation = findMutation(id);
  if (!mutation?.state.variables) return;
  if (replacedBy(mutation)) {
    const dropped = describe(mutation);
    discardWrite(id);
    return { dropped };
  }
  const variables = mutation.state.variables;
  queryClient.getMutationCache().remove(mutation);
  void queryClient
    .getMutationCache()
    .build(queryClient, { mutationKey: mutation.options.mutationKey })
    .execute(variables)
    .catch(() => {});
  return undefined;
}

/** After signing in again: sends the writes the server refused for want of a session, in order. */
export function resendAfterSignIn() {
  queryClient
    .getMutationCache()
    .findAll({ mutationKey: [SCOPE], status: "error" })
    .filter((m) => isSignedOut(m.state.error))
    .sort((a, b) => a.mutationId - b.mutationId)
    .forEach((m) => retryWrite(m.mutationId));
}
