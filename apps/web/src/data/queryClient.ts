import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import {
  persistQueryClientRestore,
  persistQueryClientSave,
  persistQueryClientSubscribe,
  type PersistedClient,
  type Persister,
} from "@tanstack/query-persist-client-core";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  defaultShouldDehydrateQuery,
  onlineManager,
  type Query,
} from "@tanstack/react-query";
import { del, delMany, get, keys, set } from "idb-keyval";
import { isNetworkError, noteResult, statusOf, watchConnectivity } from "./connectivity.ts";

/**
 * How long the offline copy is kept without being opened. A Trip runs for weeks; the copy is
 * refreshed on every sync. (Also the queries' gcTime, which must not be shorter, and must stay
 * under setTimeout's limit of 24.8 days.)
 */
export const OFFLINE_MAX_AGE = 21 * 24 * 60 * 60 * 1000;

/** The IndexedDB key of the offline copy (and the prefix of anything else it stores). */
const OFFLINE_KEY = "travelog-offline";

/** Queries retry server errors, but not refusals (4xx) and never while offline. */
function retryRead(failureCount: number, error: unknown) {
  if (!onlineManager.isOnline() || isNetworkError(error)) return false;
  const status = statusOf(error);
  if (status !== undefined && status < 500) return false;
  return failureCount < 3;
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onSuccess: () => noteResult(),
    onError: (error) => noteResult(error),
  }),
  mutationCache: new MutationCache({
    onSuccess: () => noteResult(),
    onError: (error) => noteResult(error),
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: OFFLINE_MAX_AGE,
      // Show what's cached at once, try the network once, and refresh when back online.
      networkMode: "offlineFirst",
      retry: retryRead,
    },
  },
});

/**
 * The shape of the offline copy. A new build keeps the cached queries (they are only marked
 * stale, see `startOfflineCache`), so a phone that first opens a new build offline still has its
 * Trip. Bump this by hand only when a change makes old cached data wrong for the new code: a query
 * key that now holds a different shape, or an API answer the screens can no longer read. Bumping
 * drops every cached query once (queued writes are kept), so the Trip is gone offline until it
 * is opened online again.
 */
const CACHE_SCHEMA = 1;
const buster = `schema-${CACHE_SCHEMA}`;

/** Only queued writes (see offline.ts) are kept; they belong to the "offline" scope. */
const isQueuedWrite = (m: { options: { scope?: { id: string } } }) => m.options.scope?.id === "offline";

/**
 * Not stored: the session (it holds a token, and the guard copes without it offline), Google
 * data (`["live", …]`, ADR 0002), a Trip's sharing settings (the secret Share link and
 * Calendar URL) and what a Share link shows (`["share", token, …]`: the token is the secret).
 */
const shouldDehydrateQuery = (query: Query) => {
  const [first, , third] = query.queryKey;
  return (
    defaultShouldDehydrateQuery(query) &&
    first !== "session" &&
    first !== "live" &&
    first !== "share" &&
    !(first === "trip" && third === "sharing")
  );
};

/**
 * The persisted copy, in IndexedDB. Two adjustments to what TanStack Query stores:
 * - A write that was in flight when the page closed is stored as paused, so it is resumed
 *   (with its Idempotency-Key, so a write that did arrive is not applied twice).
 * - A new cache schema drops the cached queries but keeps the queued writes: they are the user's.
 */
function offlinePersister(base: Persister): Persister {
  return {
    persistClient: (client) =>
      base.persistClient({
        ...client,
        clientState: {
          ...client.clientState,
          mutations: client.clientState.mutations.map((m) => ({
            ...m,
            state: {
              ...m.state,
              isPaused: m.state.status === "pending" ? true : m.state.isPaused,
              // Errors don't survive JSON; keep what the review list needs.
              error: m.state.error && {
                name: m.state.error.name,
                message: m.state.error.message,
                status: statusOf(m.state.error),
              },
            },
          })),
        },
      }),
    restoreClient: async () => {
      const client = (await base.restoreClient()) as PersistedClient | undefined;
      if (!client || client.buster === buster) return client;
      return { ...client, buster, clientState: { mutations: client.clientState.mutations, queries: [] } };
    },
    removeClient: () => base.removeClient(),
  };
}

/**
 * Restores the offline copy (cached queries and queued writes) and keeps it up to date. Resolves
 * when the app can render; queued writes are resumed then (they wait while offline).
 */
export async function startOfflineCache() {
  watchConnectivity();
  const persister = (throttleTime: number) =>
    offlinePersister(
      createAsyncStoragePersister({
        storage: { getItem: get<string>, setItem: set, removeItem: del },
        key: OFFLINE_KEY,
        throttleTime,
      }),
    );
  const options = {
    queryClient,
    persister: persister(500),
    buster,
    maxAge: OFFLINE_MAX_AGE,
    dehydrateOptions: {
      shouldDehydrateQuery,
      shouldDehydrateMutation: (m: Parameters<typeof isQueuedWrite>[0] & { state: { status: string } }) =>
        isQueuedWrite(m) && (m.state.status === "pending" || m.state.status === "error"),
    },
  };
  try {
    await persistQueryClientRestore(options);
  } catch {
    // A copy that can't be read is discarded; the app starts empty and refetches.
  }
  // The copy may be older than the server, or come from an earlier build: every query is stale,
  // so each refetches when a screen uses it and the server can be reached.
  void queryClient.invalidateQueries({ refetchType: "none" });
  const unsubscribe = persistQueryClientSubscribe(options);
  // A phone may close the app any time after it goes to the background: save right away then.
  const now = { ...options, persister: persister(0) };
  const saveNow = () => {
    if (document.visibilityState === "hidden") void persistQueryClientSave(now).catch(() => {});
  };
  document.addEventListener("visibilitychange", saveNow);
  stopPersisting = () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", saveNow);
  };
  void queryClient.resumePausedMutations();
}

let stopPersisting = () => {};

/**
 * Forgets everything this device keeps (signing out): the cached queries and queued writes in
 * memory and the offline copy in IndexedDB. Nothing is saved after this; the page must be
 * loaded again to start over.
 */
export async function clearOfflineCopy() {
  stopPersisting();
  queryClient.clear();
  const stored = (await keys()).filter((key) => typeof key === "string" && key.startsWith(OFFLINE_KEY));
  await delMany(stored);
}
