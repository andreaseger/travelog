import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { recomputePlan, type EntryPatch } from "../features/day/plan.ts";
import { api } from "../lib/api.ts";
import { defineOfflineMutation, useOfflineMutation } from "./offline.ts";
import { ok } from "./trip.ts";

// Day Plans: the query per date and one small hook per change. Each change updates the cache
// right away (times recomputed on the client) and settles with the server's answer, so the
// screens never wait. Marking done or skipped, reordering and moving a Visit also work offline
// (decision 35): they are queued and sent later, see data/offline.ts.

const tripApi = api.api.trips[":tripId"];
const dayApi = tripApi.days[":date"];

export type DayPlan = InferResponseType<(typeof dayApi)["$get"], 200>;
export type PlanItem = DayPlan["items"][number];
export type DestinationIdea = InferResponseType<
  (typeof tripApi.destinations)[":id"]["ideas"]["$get"],
  200
>[number];

type Reply = { ok: boolean; status: number; statusText: string; json(): Promise<unknown> };

/** Like `ok()`, for routes whose validation errors widen the client's response union. */
async function send<T>(res: Reply): Promise<T> {
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  return (await res.json()) as T;
}

const dayKey = (tripId: string, date: string) => ["trip", tripId, "day", date] as const;
const ideasKey = (tripId: string, destinationId: string) => ["trip", tripId, "ideas", destinationId] as const;

/** A day with its Hop travel times; missing ones are fetched from Google first when the server can. */
export const dayQuery = (tripId: string, date: string) =>
  queryOptions({
    queryKey: dayKey(tripId, date),
    queryFn: async () =>
      send<DayPlan>(await dayApi.$get({ param: { tripId, date }, query: { refresh: "routes" } })),
  });

export function useDayPlan(tripId: string, date: string) {
  return useQuery(dayQuery(tripId, date));
}

/** A Destination's Ideas with the Days they are scheduled on (the drawer of unscheduled Ideas). */
export const ideasQuery = (tripId: string, destinationId: string) =>
  queryOptions({
    queryKey: ideasKey(tripId, destinationId),
    queryFn: async () =>
      ok(await tripApi.destinations[":id"].ideas.$get({ param: { tripId, id: destinationId } })),
  });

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

const refreshDay = (client: QueryClient, tripId: string, date: string) =>
  client.invalidateQueries({ queryKey: dayKey(tripId, date) });
/** Ideas carry their Visit badges, so scheduling changes refresh every idea list of the Trip. */
const refreshIdeas = (client: QueryClient, tripId: string) =>
  client.invalidateQueries({ queryKey: ["trip", tripId, "ideas"] });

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
  onSettled: (client, { tripId, date }) => refreshDay(client, tripId, date),
});

/** A new order for a day: every key of the day, derived blocks included. */
export function useReorderDay(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    reorderDay,
    { tripId },
    {
      onMutate: ({ date, ids }) =>
        optimistic(client, tripId, date, (plan) => recomputePlan(plan, { keys: ids })),
      onError: (_error, _vars, rollback) => rollback?.(),
      onSuccess: (plan, { date }) => client.setQueryData(dayKey(tripId, date), plan),
    },
  );
}

type Move = { tripId: string; id: string; from: string; to: string; restore?: string[] };

const moveVisit = defineOfflineMutation("day.moveVisit", {
  mutationFn: async ({ tripId, id, to, restore }: Move, init) => {
    await send(await tripApi.entries[":id"].move.$post({ param: { tripId, id }, json: { date: to } }, init));
    // The order is a second request: its own key, derived from the move's, so a retry repeats neither.
    if (restore)
      await putOrder(tripId, to, restore, {
        headers: { "Idempotency-Key": `${init.headers["Idempotency-Key"]}:order` },
      });
  },
  describe: ({ from, to }) => `Move a Visit from ${from} to ${to}`,
  touches: ({ id }) => [id],
  onSettled: (client, { tripId, from, to }) => {
    void refreshDay(client, tripId, from);
    void refreshDay(client, tripId, to);
    void refreshIdeas(client, tripId);
  },
});

/** Moves a Visit to the end of another day. `restore` puts a day back in an earlier order (Undo). */
export function useMoveVisit(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    moveVisit,
    { tripId },
    {
      onMutate: ({ id, from }) =>
        optimistic(client, tripId, from, (plan) => recomputePlan(plan, { remove: id })),
      onError: (_error, _vars, rollback) => rollback?.(),
    },
  );
}

/** Takes a Visit off its day; the Idea stays on its board. */
export function useRemoveEntry(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    // Visits are added and removed one after another (as on the board), so an Undo never
    // overtakes the add it undoes.
    scope: { id: `visits:${tripId}` },
    mutationFn: async ({ id }: { id: string; date: string }) => {
      const res = await tripApi.entries[":id"].$delete({ param: { tripId, id } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    },
    onMutate: ({ id, date }) =>
      optimistic(client, tripId, date, (plan) => recomputePlan(plan, { remove: id })),
    onError: (_error, _vars, rollback) => rollback?.(),
    onSettled: (_data, _error, { date }) => {
      void refreshDay(client, tripId, date);
      void refreshIdeas(client, tripId);
    },
  });
}

export type NewVisit = {
  id: string;
  ideaId: string;
  anchorTime?: string | null;
  durationMin?: number | null;
  hopMode?: "walk" | "transit" | "taxi" | "car" | null;
  hopMinutes?: number | null;
};

/** Schedules an Idea at the end of a day; `restore` then puts the day in that order (Undo of a removal). */
export function useAddVisit(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: `visits:${tripId}` },
    mutationFn: async ({ date, visit, restore }: { date: string; visit: NewVisit; restore?: string[] }) => {
      await send(await dayApi.entries.$post({ param: { tripId, date }, json: { kind: "visit", ...visit } }));
      if (restore) return putOrder(tripId, date, restore);
      return null;
    },
    onSettled: (_data, _error, { date }) => {
      void refreshDay(client, tripId, date);
      void refreshIdeas(client, tripId);
    },
  });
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
