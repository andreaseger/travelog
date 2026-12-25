import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import {
  persistQueryClientSave,
  persistQueryClientSubscribe,
  type PersistedClient,
} from "@tanstack/query-persist-client-core";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  dehydrate,
  hydrate,
  onlineManager,
  type DehydratedState,
  type Mutation,
  type Query,
} from "@tanstack/react-query";
import { del, delMany, get, keys, set } from "idb-keyval";
import { isNetworkError, noteResult, statusOf, watchConnectivity } from "./connectivity.ts";
import { claimTab, exclusively, openTabs, tabsKnown, whenClosed } from "./tabs.ts";

/**
 * How long the offline copy is kept without being opened. A Trip runs for weeks; the copy is
 * refreshed on every sync. (Also the queries' gcTime, which must not be shorter, and must stay
 * under setTimeout's limit of 24.8 days.)
 */
export const OFFLINE_MAX_AGE = 21 * 24 * 60 * 60 * 1000;

/** The IndexedDB key of the cached queries, and the prefix of everything the offline copy stores. */
const OFFLINE_KEY = "travelog-offline";
/** The IndexedDB key of one tab's queued writes. */
const WRITES_KEY = `${OFFLINE_KEY}:writes:`;

/** Queries retry server errors, but not refusals (4xx) and never while offline. */
function retryRead(failureCount: number, error: unknown) {
  if (!onlineManager.isOnline() || isNetworkError(error)) return false;
  const status = statusOf(error);
  if (status !== undefined && status < 500) return false;
  return failureCount < 3;
}

/** The server says this Trip isn't there for this user: deleted, or no longer shared with them. */
export class TripGoneError extends Error {
  readonly status = 404;
  constructor(readonly tripId: string) {
    super("Trip not found");
  }
}

let whenTripGone = () => {};
/** What to do when the copy of a Trip on this device was dropped: load the page again. */
export const onTripGone = (then: () => void) => void (whenTripGone = then);

/** Nothing of a Trip the server no longer shows stays here, in memory or in the offline copy. */
function forgetTrip(tripId: string, query: { state: { data: unknown } }) {
  // Only the first time: loading the page again asks once more and gets the same answer.
  if (query.state.data === undefined) return;
  // After the query has finished with this error.
  queueMicrotask(() => {
    queryClient.removeQueries({ queryKey: ["trip", tripId] });
    whenTripGone();
  });
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onSuccess: () => noteResult(),
    onError: (error, query) => {
      noteResult(error);
      if (error instanceof TripGoneError) forgetTrip(error.tripId, query);
    },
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
const CACHE_SCHEMA = 13;
const buster = `schema-${CACHE_SCHEMA}`;

/**
 * What has data is stored, also when refreshing it failed: without a connection every refresh fails,
 * and the copy would lose all of it. Not stored: the session (it holds a token, and the guard copes without it offline), search
 * suggestions (`["live", …]`), a Trip's sharing settings (the secret Share link and
 * Calendar URL) and what a Share link shows (`["share", token, …]`: the token is the secret).
 */
const shouldDehydrateQuery = (query: Query) => {
  const [first, , third] = query.queryKey;
  return (
    query.state.data !== undefined &&
    first !== "session" &&
    first !== "live" &&
    first !== "share" &&
    !(first === "trip" && third === "sharing")
  );
};

// The offline copy, in IndexedDB, in two parts:
//
// - The cached queries, under OFFLINE_KEY. Every tab writes all of its cache there; the last one
//   wins, which is fine for a cache (each query refetches when it is used online).
// - The queued writes, one key per tab (WRITES_KEY + tab id), written only by that tab. Writes
//   are the user's and must never be lost: when every tab wrote its whole state to one key, a
//   tab that didn't know a write queued in another could erase it.
//
// Each tab holds a Web Lock while it is open (tabs.ts). When a tab closes, the writes it had not
// sent are adopted by another open tab (the moment its lock is released) or by the next tab to
// start: that tab takes them into its own queue and own key, and only then deletes the old key.
// A write is held by one tab at a time, so it is sent once; a sent write leaves its tab's queue
// and so its key, and is not brought back. (The Idempotency-Key still protects against a crash
// between adopting and deleting.) This was chosen over one writer tab, because a write queued in
// another tab would need forwarding to it, and over merging every tab's writes into one key,
// because telling a sent write from a not-yet-seen one then needs tombstones.

/** What TanStack Query stores of a write, adjusted to survive JSON and a reload. */
function storable(mutations: DehydratedState["mutations"]): DehydratedState["mutations"] {
  return mutations.map((m) => ({
    ...m,
    state: {
      ...m.state,
      // A write in flight when the page closed is resumed (with its Idempotency-Key, so a write
      // that did arrive is not applied twice).
      isPaused: m.state.status === "pending" ? true : m.state.isPaused,
      // Errors don't survive JSON; keep what the review list needs.
      error: m.state.error && {
        name: m.state.error.name,
        message: m.state.error.message,
        status: statusOf(m.state.error),
      },
    },
  }));
}

type StoredWrites = { mutations: DehydratedState["mutations"] };

async function readJson<T>(key: string): Promise<T | undefined> {
  try {
    const text = await get<string>(key);
    return text ? (JSON.parse(text) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** The cached queries, unless too old or from another cache schema. */
async function readQueries(): Promise<PersistedClient | undefined> {
  const client = await readJson<PersistedClient>(OFFLINE_KEY);
  if (!client) return undefined;
  if (client.buster !== buster || Date.now() - client.timestamp > OFFLINE_MAX_AGE)
    return { ...client, clientState: { ...client.clientState, queries: [] } };
  return client;
}

/** A stored query as it was before refreshing it failed: whether it can be refreshed now is not known yet. */
const fresh = (query: DehydratedState["queries"][number]): typeof query => ({
  ...query,
  state: {
    ...query.state,
    status: "success",
    error: null,
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchStatus: "idle",
  },
});

type Persistence = { tabId: string; shouldPersistWrite: (mutation: Mutation) => boolean };

let saving = Promise.resolve();
let saveQueued = false;

/**
 * Writes this tab's queued writes to its key. Saves run one after another and each stores the
 * queue as it is when the save runs, so the last save always has the latest queue.
 */
function saveWrites({ tabId, shouldPersistWrite }: Persistence): Promise<void> {
  if (!saveQueued) {
    saveQueued = true;
    saving = saving
      .then(async () => {
        saveQueued = false;
        const { mutations } = dehydrate(queryClient, {
          shouldDehydrateQuery: () => false,
          shouldDehydrateMutation: shouldPersistWrite,
        });
        await set(
          WRITES_KEY + tabId,
          JSON.stringify({ mutations: storable(mutations) } satisfies StoredWrites),
        );
      })
      .catch(() => {});
  }
  return saving;
}

/**
 * Takes over the writes of tabs that have closed: into this tab's queue, then into its key, and
 * only then are the old keys deleted. `legacy` also takes the writes kept with the queries by
 * builds before writes were stored per tab.
 */
function adoptWrites(persistence: Persistence, legacy = false) {
  return exclusively(`${OFFLINE_KEY}:adopt`, async () => {
    const open = await openTabs();
    const orphans = (await keys())
      .filter((key): key is string => typeof key === "string" && key.startsWith(WRITES_KEY))
      .map((key) => key.slice(WRITES_KEY.length))
      .filter((id) => id !== persistence.tabId);
    const closed = tabsKnown() ? orphans.filter((id) => !open.has(id)) : [];
    for (const id of orphans.filter((id) => open.has(id)))
      whenClosed(id, () => adoptWrites(persistence).then(() => queryClient.resumePausedMutations()));

    const found: DehydratedState["mutations"] = [];
    for (const id of closed)
      found.push(...((await readJson<StoredWrites>(WRITES_KEY + id))?.mutations ?? []));
    const old = legacy ? await readJson<PersistedClient>(OFFLINE_KEY) : undefined;
    found.push(...(old?.clientState.mutations ?? []));
    if (!found.length && !closed.length) return;

    // A write already in this tab's queue (a crash between adopting and deleting) is not doubled.
    const held = new Set(
      queryClient
        .getMutationCache()
        .getAll()
        .map((m) => (m.state.variables as { idempotencyKey?: string } | undefined)?.idempotencyKey),
    );
    const mutations = found.filter(
      (m) => !held.has((m.state.variables as { idempotencyKey?: string } | undefined)?.idempotencyKey),
    );
    hydrate(queryClient, { queries: [], mutations });
    await saveWrites(persistence);
    await delMany(closed.map((id) => WRITES_KEY + id));
    if (old?.clientState.mutations.length)
      await set(OFFLINE_KEY, JSON.stringify({ ...old, clientState: { ...old.clientState, mutations: [] } }));
  }).catch(() => {});
}

/**
 * Restores the offline copy (cached queries and queued writes) and keeps it up to date. Resolves
 * when the app can render; queued writes are resumed then (they wait while offline).
 */
export async function startOfflineCache({
  shouldPersistWrite,
}: {
  /** Which writes are kept (see offline.ts): the queued ones. */
  shouldPersistWrite: (mutation: Mutation) => boolean;
}) {
  watchConnectivity();
  const persistence = { tabId: await claimTab(), shouldPersistWrite };
  const queries = await readQueries();
  if (queries) hydrate(queryClient, { queries: queries.clientState.queries.map(fresh), mutations: [] });
  // Without Web Locks every tab is "main" and takes its writes back from that key.
  const own = await readJson<StoredWrites>(WRITES_KEY + persistence.tabId);
  if (own) hydrate(queryClient, { queries: [], mutations: own.mutations });
  await adoptWrites(persistence, true);
  // The copy may be older than the server, or come from an earlier build: every query is stale,
  // so each refetches when a screen uses it and the server can be reached.
  void queryClient.invalidateQueries({ refetchType: "none" });

  const persister = (throttleTime: number) =>
    createAsyncStoragePersister({
      storage: { getItem: get<string>, setItem: set, removeItem: del },
      key: OFFLINE_KEY,
      throttleTime,
    });
  const options = {
    queryClient,
    persister: persister(500),
    buster,
    maxAge: OFFLINE_MAX_AGE,
    dehydrateOptions: { shouldDehydrateQuery, shouldDehydrateMutation: () => false },
  };
  const unsubscribeQueries = persistQueryClientSubscribe(options);
  const unsubscribeWrites = queryClient.getMutationCache().subscribe(() => void saveWrites(persistence));
  void saveWrites(persistence);
  // A phone may close the app any time after it goes to the background: save right away then.
  const now = { ...options, persister: persister(0) };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      void persistQueryClientSave(now).catch(() => {});
      void saveWrites(persistence);
    } else {
      // A tab opened (and closed) since the last look may have left writes behind.
      void adoptWrites(persistence).then(() => queryClient.resumePausedMutations());
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  stopPersisting = () => {
    unsubscribeQueries();
    unsubscribeWrites();
    document.removeEventListener("visibilitychange", onVisibility);
  };
  void queryClient.resumePausedMutations();
}

let stopPersisting = () => {};

/**
 * Forgets everything this device keeps (signing out): the cached queries and queued writes in
 * memory and the offline copy in IndexedDB, every tab's part. Nothing is saved after this; the
 * page must be loaded again to start over.
 */
export async function clearOfflineCopy() {
  stopPersisting();
  queryClient.clear();
  await saving;
  const stored = (await keys()).filter((key) => typeof key === "string" && key.startsWith(OFFLINE_KEY));
  await delMany(stored);
}
