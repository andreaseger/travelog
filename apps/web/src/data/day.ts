import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { isEntry, recomputePlan, withEntry, type Entry, type EntryPatch } from "../features/day/plan.ts";
import { api } from "../lib/api.ts";
import { ideasQuery, type Idea } from "./board.ts";
import { statusOf } from "./connectivity.ts";
import { defineOfflineMutation, useOfflineMutation } from "./offline.ts";
import { overviewQuery } from "./trip.ts";

// Day Plans: the query per date and one small hook per change. Each change updates the cache
// right away (times recomputed on the client) and settles with the server's answer, so the
// screens never wait. All of them but the day's own times also work offline
// (decision 35): they are queued and sent later, see data/offline.ts.

const tripApi = api.api.trips[":tripId"];
const dayApi = tripApi.days[":date"];

export type DayPlan = InferResponseType<(typeof dayApi)["$get"], 200>;
export type PlanItem = DayPlan["items"][number];

type Reply = { ok: boolean; status: number; statusText: string; json(): Promise<unknown> };

/** Like `ok()`, for routes whose validation errors widen the client's response union. */
async function send<T>(res: Reply): Promise<T> {
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  return (await res.json()) as T;
}

const dayKey = (tripId: string, date: string) => ["trip", tripId, "day", date] as const;

/** A day with its Hop travel times; missing ones are fetched from Google first when the server can. */
export const dayQuery = (tripId: string, date: string) =>
  queryOptions({
    queryKey: dayKey(tripId, date),
    queryFn: async () =>
      send<DayPlan>(await dayApi.$get({ param: { tripId, date }, query: { refresh: "routes" } })),
  });

export function useDayPlan(tripId: string, date: string, enabled = true) {
  return useQuery({ ...dayQuery(tripId, date), enabled });
}

/** Applies a change to a cached day now; returns how to roll it back. */
async function optimistic(
  client: QueryClient,
  tripId: string,
  date: string,
  change: (plan: DayPlan) => DayPlan,
) {
  const key = dayKey(tripId, date);
  await client.cancelQueries({ queryKey: key });
  const before = client.getQueryData<DayPlan>(key);
  if (before) client.setQueryData(key, change(before));
  return () => client.setQueryData(key, before);
}

type Badges = Idea["visits"];

/** Changes the Visit badges of the Trip's cached Ideas now; returns how to roll it back. */
async function patchBadges(
  client: QueryClient,
  tripId: string,
  change: (visits: Badges, ideaId: string) => Badges,
) {
  const { queryKey } = ideasQuery(tripId);
  await client.cancelQueries({ queryKey });
  const before = client.getQueryData(queryKey);
  client.setQueryData(queryKey, (ideas) =>
    ideas?.map((idea) => ({ ...idea, visits: change(idea.visits, idea.id) })),
  );
  return () => client.setQueryData(queryKey, before);
}

/** A badge's position until the server answers: at the end of its day. */
const LAST = Number.MAX_SAFE_INTEGER;

/** Moves the overview's Visit counts of days now; returns how to roll it back. */
async function patchCounts(client: QueryClient, tripId: string, change: Record<string, number>) {
  const { queryKey } = overviewQuery(tripId);
  await client.cancelQueries({ queryKey });
  const before = client.getQueryData(queryKey);
  if (before)
    client.setQueryData(queryKey, {
      ...before,
      days: before.days.map((d) => ({ ...d, visits: Math.max(0, d.visits + (change[d.date] ?? 0)) })),
    });
  return () => client.setQueryData(queryKey, before);
}

const all =
  (...rollbacks: (() => void)[]) =>
  () =>
    rollbacks.forEach((rollback) => rollback());

const dayNumberOf = (client: QueryClient, tripId: string, date: string) =>
  client.getQueryData(overviewQuery(tripId).queryKey)?.days.find((d) => d.date === date)?.dayNumber ?? null;

const refreshDay = (client: QueryClient, tripId: string, date: string) =>
  client.invalidateQueries({ queryKey: dayKey(tripId, date) });
/** Ideas carry their Visit badges, so scheduling changes refresh them. */
const refreshIdeas = (client: QueryClient, tripId: string) =>
  client.invalidateQueries({ queryKey: ideasQuery(tripId).queryKey });
/** The overview counts each day's Visits and has the Conflicts, so adding or moving one changes it. */
const refreshOverview = (client: QueryClient, tripId: string) =>
  client.invalidateQueries({ queryKey: overviewQuery(tripId).queryKey });

type Init = { headers: Record<string, string> };

const updateEntry = defineOfflineMutation("day.updateEntry", {
  mutationFn: async (
    { tripId, id, patch }: { tripId: string; id: string; date: string; patch: EntryPatch },
    init: Init,
  ) => send(await tripApi.entries[":id"].$patch({ param: { tripId, id }, json: patch }, init)),
  describe: ({ date, patch }) =>
    patch.status ? `Mark a Visit ${patch.status} on ${date}` : `Change a Visit on ${date}`,
  touches: ({ id }) => [id],
  onSettled: (client, { tripId, date, patch }) => {
    void refreshDay(client, tripId, date);
    if (patch.status) void refreshIdeas(client, tripId);
  },
});

/** Changes an entry of a day: done, skipped or planned again, its Anchor, duration or Hop. */
export function useUpdateEntry(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    updateEntry,
    { tripId },
    {
      onMutate: ({ id, date, patch }) =>
        optimistic(client, tripId, date, (plan) => recomputePlan(plan, { patch: { [id]: patch } })),
      onError: (_error, _vars, rollback) => rollback?.(),
    },
  );
}

/** Marks a Visit done, skipped or planned again. */
export function useSetStatus(tripId: string) {
  const update = useUpdateEntry(tripId);
  return (id: string, date: string, status: "planned" | "done" | "skipped") =>
    update.mutate({ id, date, patch: { status } });
}

async function putOrder(tripId: string, date: string, ids: string[], init?: Init) {
  return send<DayPlan>(await dayApi.order.$put({ param: { tripId, date }, json: { ids } }, init));
}

/**
 * The order that goes with an entry just added or moved: a request of its own, with a key derived from the
 * first one's, so a retry repeats neither. When someone changed the day meanwhile the server refuses it; the
 * entry is there all the same, at the end, so that is no failure of the write.
 */
async function putOrderAfter(tripId: string, date: string, ids: string[], init: Init) {
  const headers = { "Idempotency-Key": `${init.headers["Idempotency-Key"]}:order` };
  await putOrder(tripId, date, ids, { headers }).catch((error: unknown) => {
    const status = statusOf(error);
    if (status === undefined || status >= 500 || status === 401) throw error;
  });
}

const reorderDay = defineOfflineMutation("day.reorder", {
  mutationFn: (
    {
      tripId,
      date,
      ids,
    }: { tripId: string; date: string; ids: string[]; /** The entries moved. */ moved?: string[] },
    init,
  ) => putOrder(tripId, date, ids, init),
  describe: ({ date }) => `New order for ${date}`,
  touches: ({ moved }) => moved ?? [],
  replaces: (newer, older) => newer.tripId === older.tripId && newer.date === older.date,
  onSettled: (client, { tripId, date }) => {
    void refreshDay(client, tripId, date);
    void refreshIdeas(client, tripId);
  },
});

/** A new order for a day: every key of the day, derived blocks included. */
export function useReorderDay(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    reorderDay,
    { tripId },
    {
      onMutate: async ({ date, ids }) =>
        all(
          await optimistic(client, tripId, date, (plan) => recomputePlan(plan, { keys: ids })),
          await patchBadges(client, tripId, (visits) =>
            visits.map((v) => (ids.includes(v.entryId) ? { ...v, position: ids.indexOf(v.entryId) } : v)),
          ),
        ),
      onError: (_error, _vars, rollback) => rollback?.(),
      onSuccess: (plan, { date }) => client.setQueryData(dayKey(tripId, date), plan),
    },
  );
}

type Move = { tripId: string; id: string; from: string; to: string; restore?: string[] };

const moveVisit = defineOfflineMutation("day.moveVisit", {
  mutationFn: async ({ tripId, id, to, restore }: Move, init) => {
    await send(await tripApi.entries[":id"].move.$post({ param: { tripId, id }, json: { date: to } }, init));
    if (restore) await putOrderAfter(tripId, to, restore, init);
  },
  describe: ({ from, to }) => `Move a Visit from ${from} to ${to}`,
  touches: ({ id }) => [id],
  onSettled: (client, { tripId, from, to }) => {
    void refreshDay(client, tripId, from);
    void refreshDay(client, tripId, to);
    void refreshIdeas(client, tripId);
    void refreshOverview(client, tripId);
  },
});

/** Moves a Visit to the end of another day. `restore` puts a day back in an earlier order (Undo). */
export function useMoveVisit(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    moveVisit,
    { tripId },
    {
      onMutate: async ({ id, from, to, restore }) => {
        const entry = client.getQueryData<DayPlan>(dayKey(tripId, from))?.items.find((i) => i.key === id);
        const moved = entry && isEntry(entry) ? entry.entry : null;
        return all(
          await optimistic(client, tripId, from, (plan) => recomputePlan(plan, { remove: id })),
          await optimistic(client, tripId, to, (plan) => {
            if (!moved) return plan;
            const added = withEntry(plan, moved);
            return restore ? recomputePlan(added, { keys: restore }) : added;
          }),
          await patchBadges(client, tripId, (visits) =>
            visits.map((v) =>
              v.entryId === id
                ? { ...v, date: to, dayNumber: dayNumberOf(client, tripId, to), position: LAST }
                : v,
            ),
          ),
          await patchCounts(client, tripId, { [from]: -1, [to]: 1 }),
        );
      },
      onError: (_error, _vars, rollback) => rollback?.(),
    },
  );
}

const removeEntry = defineOfflineMutation("day.removeEntry", {
  mutationFn: async ({ tripId, id }: { tripId: string; id: string; date: string }, init) => {
    const res = await tripApi.entries[":id"].$delete({ param: { tripId, id } }, init);
    if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  },
  describe: ({ date }) => `Take a Visit off ${date}`,
  touches: ({ id }) => [id],
  onSettled: (client, { tripId, date }) => {
    void refreshDay(client, tripId, date);
    void refreshIdeas(client, tripId);
    void refreshOverview(client, tripId);
  },
});

/** Takes a Visit off its day; the Idea stays. */
export function useRemoveEntry(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    removeEntry,
    { tripId },
    {
      onMutate: async ({ id, date }) =>
        all(
          await optimistic(client, tripId, date, (plan) => recomputePlan(plan, { remove: id })),
          await patchBadges(client, tripId, (visits) => visits.filter((v) => v.entryId !== id)),
          await patchCounts(client, tripId, { [date]: -1 }),
        ),
      onError: (_error, _vars, rollback) => rollback?.(),
    },
  );
}

export type NewVisit = {
  id: string;
  ideaId: string;
  anchorTime?: string | null;
  durationMin?: number | null;
  hopMode?: "walk" | "transit" | "taxi" | "car" | null;
  hopMinutes?: number | null;
  /** Accepted as a Day Trip from this Destination, kept when Undo puts the Visit back. */
  dayTripFromId?: string | null;
};

type Add = { tripId: string; date: string; visit: NewVisit; restore?: string[] };

const addVisit = defineOfflineMutation("day.addVisit", {
  mutationFn: async ({ tripId, date, visit, restore }: Add, init) => {
    await send(
      await dayApi.entries.$post({ param: { tripId, date }, json: { kind: "visit", ...visit } }, init),
    );
    if (restore) await putOrderAfter(tripId, date, restore, init);
  },
  describe: ({ date }) => `Add a Visit to ${date}`,
  touches: ({ visit }) => [visit.id],
  onSettled: (client, { tripId, date }) => {
    void refreshDay(client, tripId, date);
    void refreshIdeas(client, tripId);
    void refreshOverview(client, tripId);
  },
});

/** Schedules an Idea at the end of a day; `restore` then puts the day in that order (Undo of a removal). */
export function useAddVisit(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    addVisit,
    { tripId },
    {
      onMutate: async ({ date, visit, restore }) => {
        const idea = client.getQueryData(ideasQuery(tripId).queryKey)?.find((i) => i.id === visit.ideaId);
        if (!idea) return () => {};
        const { visits: _visits, city: _city, ...own } = idea;
        const entry: Entry = {
          anchorTime: null,
          durationMin: null,
          hopMode: null,
          hopMinutes: null,
          dayTripFromId: null,
          ...visit,
          tripId,
          date,
          kind: "visit",
          status: "planned",
          position: 0,
          afterBlock: null,
          note: null,
          price: null,
          currency: null,
          createdAt: "",
          updatedAt: "",
          idea: own,
        };
        return all(
          await optimistic(client, tripId, date, (plan) => {
            const added = withEntry(plan, entry);
            return restore ? recomputePlan(added, { keys: restore }) : added;
          }),
          await patchBadges(client, tripId, (visits, ideaId) =>
            ideaId === idea.id
              ? [
                  ...visits,
                  {
                    entryId: visit.id,
                    date,
                    dayNumber: dayNumberOf(client, tripId, date),
                    status: "planned" as const,
                    position: LAST,
                  },
                ]
              : visits,
          ),
          await patchCounts(client, tripId, { [date]: 1 }),
        );
      },
      onError: (_error, _vars, rollback) => rollback?.(),
    },
  );
}

/** What marks the title of a day as waiting, see `useWaitingIds`. */
export const titleId = (tripId: string, date: string) => `title:${tripId}:${date}`;

const setTitle = defineOfflineMutation("day.setTitle", {
  mutationFn: async (
    { tripId, date, title }: { tripId: string; date: string; title: string | null },
    init: Init,
  ) => send(await dayApi.$patch({ param: { tripId, date }, json: { title } }, init)),
  describe: ({ date, title }) => (title ? `Title “${title}” for ${date}` : `Take the title off ${date}`),
  touches: ({ tripId, date }) => [titleId(tripId, date)],
  replaces: (newer, older) => newer.tripId === older.tripId && newer.date === older.date,
  onSettled: (client, { tripId, date }) => {
    void refreshDay(client, tripId, date);
    void refreshOverview(client, tripId);
  },
});

/** Gives a day a title, or takes it off with null. */
export function useSetDayTitle(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    setTitle,
    { tripId },
    {
      onMutate: async ({ date, title }) => {
        const { queryKey } = overviewQuery(tripId);
        await client.cancelQueries({ queryKey });
        const before = client.getQueryData(queryKey);
        client.setQueryData(
          queryKey,
          (overview) =>
            overview && {
              ...overview,
              days: overview.days.map((d) => (d.date === date ? { ...d, title } : d)),
            },
        );
        return () => client.setQueryData(queryKey, before);
      },
      onError: (_error, _vars, rollback) => rollback?.(),
    },
  );
}

/** The day's own start and end time (null goes back to the Trip default). */
export function useDaySettings(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      date,
      ...json
    }: {
      date: string;
      startTime?: string | null;
      endTime?: string | null;
    }) => send(await dayApi.$patch({ param: { tripId, date }, json })),
    onSettled: (_data, _error, { date }) => refreshDay(client, tripId, date),
  });
}
