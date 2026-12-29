import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ClientResponse, InferRequestType, InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { defineOfflineMutation, useOfflineMutation } from "./offline.ts";
import { allIdeasKey } from "./allIdeas.ts";
import { ok } from "./trip.ts";

const tripApi = api.api.trips[":tripId"];

export type DestinationDetail = InferResponseType<(typeof tripApi.destinations)[":id"]["$get"], 200>;
export type Idea = InferResponseType<typeof tripApi.ideas.$get, 200>[number];
export type Visit = Idea["visits"][number];
export type IdeaInput = InferRequestType<typeof tripApi.ideas.$post>["json"];
/** A change also says what is for this Trip only. */
export type IdeaChange = InferRequestType<(typeof tripApi.ideas)[":id"]["$patch"]>["json"];
export type Todos = InferResponseType<typeof tripApi.todos.$get, 200>;
export type Todo = Todos["manual"][number];
export type InboxItem = InferResponseType<typeof tripApi.inbox.$get, 200>[number];
export type InboxInput = InferRequestType<typeof tripApi.inbox.$post>["json"];
export type InboxConvertInput = InferRequestType<(typeof tripApi.inbox)[":id"]["convert"]["$post"]>["json"];

/** The body of a 2xx response; routes with a validator also declare their 400, which this leaves out. */
type Success<R> =
  R extends ClientResponse<infer T, infer S, "json"> ? (S extends 200 | 201 ? T : never) : never;

// oxlint-disable-next-line typescript/no-explicit-any
async function okBody<R extends ClientResponse<any, any, "json">>(res: R): Promise<Success<R>> {
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  return res.json() as Promise<Success<R>>;
}

const keys = {
  destination: (tripId: string, id: string) => ["trip", tripId, "destination", id] as const,
  ideas: (tripId: string): readonly string[] => ["trip", tripId, "ideas"],
  hidden: (tripId: string) => ["trip", tripId, "hiddenIdeas"] as const,
  todos: (tripId: string) => ["trip", tripId, "todos"] as const,
  inbox: (tripId: string) => ["trip", tripId, "inbox"] as const,
};

/** A Destination with its notes. */
export const destinationQuery = (tripId: string, id: string) =>
  queryOptions({
    queryKey: keys.destination(tripId, id),
    queryFn: async () =>
      (await ok(await tripApi.destinations[":id"].$get({ param: { tripId, id } }))) as DestinationDetail,
  });

/** Which Ideas a Trip shows: those near its Stops and its own, or all there are. */
export type IdeaScope = "near" | "everywhere";

/**
 * The Ideas of the Trip, each with its Visit badges: those near its Stops and those added on it.
 * One list for all screens: what is in a city, near it or on the way follows from it
 * (features/nearness.ts).
 */
export const ideasQuery = (tripId: string, scope: IdeaScope = "near") =>
  queryOptions({
    queryKey: scope === "near" ? keys.ideas(tripId) : [...keys.ideas(tripId), scope],
    queryFn: async () =>
      (await okBody(
        await tripApi.ideas.$get({ param: { tripId }, query: scope === "near" ? {} : { scope } }),
      )) as Idea[],
  });

export const hiddenIdeasQuery = (tripId: string) =>
  queryOptions({
    queryKey: keys.hidden(tripId),
    queryFn: async () => ok(await tripApi.ideas.hidden.$get({ param: { tripId } })),
  });

export const todosQuery = (tripId: string) =>
  queryOptions({
    queryKey: keys.todos(tripId),
    queryFn: async () => (await ok(await tripApi.todos.$get({ param: { tripId } }))) as Todos,
  });

export const inboxQuery = (tripId: string) =>
  queryOptions({
    queryKey: keys.inbox(tripId),
    queryFn: async () => (await ok(await tripApi.inbox.$get({ param: { tripId } }))) as InboxItem[],
  });

export const useDestination = (tripId: string, id: string) => useQuery(destinationQuery(tripId, id));
export const useIdeas = (tripId: string, scope: IdeaScope = "near") => useQuery(ideasQuery(tripId, scope));
export const useTodos = (tripId: string) => useQuery(todosQuery(tripId));
export const useInbox = (tripId: string) => useQuery(inboxQuery(tripId));

/** Changes the Trip's cached Ideas, near and everywhere; returns how to roll it back. */
export async function patchIdeas(client: QueryClient, tripId: string, change: (ideas: Idea[]) => Idea[]) {
  const queryKey = keys.ideas(tripId);
  await client.cancelQueries({ queryKey });
  const before = client.getQueriesData<Idea[]>({ queryKey });
  client.setQueriesData<Idea[]>({ queryKey }, (ideas) => ideas && change(ideas));
  return () => {
    for (const [key, ideas] of before) client.setQueryData(key, ideas);
  };
}

/** An Idea the Trip's screens have loaded, whichever list it is in. */
export const cachedIdea = (client: QueryClient, tripId: string, id: string) =>
  client
    .getQueriesData<Idea[]>({ queryKey: keys.ideas(tripId) })
    .flatMap(([, ideas]) => ideas ?? [])
    .find((idea) => idea.id === id);

/** What is shared about an Idea shows on every Trip and in All Ideas. */
export const refreshAllIdeas = (client: QueryClient) => client.invalidateQueries({ queryKey: allIdeasKey });

/**
 * Puts a just created Idea into the cached list, so a Visit added right after finds it there
 * (the add shows at once) without waiting for the list to load again.
 */
export function keepNewIdea(client: QueryClient, tripId: string, idea: Omit<Idea, "visits">) {
  client.setQueriesData<Idea[]>({ queryKey: keys.ideas(tripId) }, (ideas) =>
    ideas && !ideas.some((i) => i.id === idea.id) ? [...ideas, { ...idea, visits: [] }] : ideas,
  );
}

/** The Trip's lists after a write: adding a place that was hidden takes it off the hidden ones. */
export function refreshIdeas(client: QueryClient, tripId: string) {
  void client.invalidateQueries({ queryKey: keys.ideas(tripId) });
  void client.invalidateQueries({ queryKey: keys.hidden(tripId) });
  void refreshAllIdeas(client);
}

/** Creates an Idea (with a client-made id) or changes one. */
export function useSaveIdea(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      input,
      isNew,
    }: { id: string } & ({ input: IdeaInput; isNew: true } | { input: IdeaChange; isNew: false })) =>
      isNew
        ? okBody(await tripApi.ideas.$post({ param: { tripId }, json: { ...input, id } }))
        : okBody(await tripApi.ideas[":id"].$patch({ param: { tripId, id }, json: input })),
    onSuccess: (idea) => keepNewIdea(client, tripId, idea),
    onSettled: (_idea, _error, { isNew }) => {
      refreshIdeas(client, tripId);
      // The Day Plans show the Idea's name, place and duration, and its place decides the Conflicts.
      if (isNew) return;
      void client.invalidateQueries({ queryKey: ["trip", tripId, "day"] });
      void client.invalidateQueries({ queryKey: ["trip", tripId, "overview"] });
    },
  });
}

/** Keeps an Idea with a Destination, wherever it is, or no longer (`null`). */
export function useKeepWith(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, destinationId }: { id: string; destinationId: string | null }) =>
      okBody(await tripApi.ideas[":id"].$patch({ param: { tripId, id }, json: { destinationId } })),
    onMutate: async ({ id, destinationId }) => ({
      rollback: await patchIdeas(client, tripId, (ideas) =>
        ideas.map((i) => (i.id === id ? { ...i, destinationId } : i)),
      ),
    }),
    onError: (_error, _vars, context) => context?.rollback(),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.ideas(tripId) });
      void client.invalidateQueries({ queryKey: ["trip", tripId, "overview"] });
    },
  });
}

/** Undoes adding an Idea: the Trip has nothing to say about it any more. */
export function useTakeBackIdea(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await tripApi.ideas[":id"].$delete({ param: { tripId, id }, query: { takeBack: "1" } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    },
    onMutate: async (id) => ({
      rollback: await patchIdeas(client, tripId, (ideas) => ideas.filter((i) => i.id !== id)),
    }),
    onError: (_error, _id, context) => context?.rollback(),
    // Its Visits go too, so the Day Plans and the overview change with it.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["trip", tripId] });
      void refreshAllIdeas(client);
    },
  });
}

/** Hides an Idea on this Trip only and takes its Visits off their days; answers with what undoes that. */
export function useHideIdea(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      (await okBody(await tripApi.ideas[":id"].hide.$post({ param: { tripId, id } }))).undo,
    onMutate: async (id) => ({
      rollback: await patchIdeas(client, tripId, (ideas) => ideas.filter((i) => i.id !== id)),
    }),
    onError: (_error, _id, context) => context?.rollback(),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["trip", tripId] });
      void refreshAllIdeas(client);
    },
  });
}

/** Shows a hidden Idea on the Trip again. */
export function useShowIdea(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      okBody(await tripApi.ideas[":id"].$patch({ param: { tripId, id }, json: { hidden: false } })),
    onSettled: () => refreshIdeas(client, tripId),
  });
}

export function useSaveDestinationNotes(tripId: string, destinationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (notes: string) =>
      okBody(
        await tripApi.destinations[":id"].$patch({ param: { tripId, id: destinationId }, json: { notes } }),
      ),
    onSuccess: (saved) =>
      client.setQueryData<DestinationDetail>(keys.destination(tripId, destinationId), (before) =>
        before ? { ...before, notes: saved.notes } : before,
      ),
  });
}

export function useToggleTodo(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, done }: { id: string; done: boolean }) =>
      okBody(await tripApi.todos[":id"].$patch({ param: { tripId, id }, json: { done } })),
    onMutate: async ({ id, done }) => {
      await client.cancelQueries({ queryKey: keys.todos(tripId) });
      const before = client.getQueryData<Todos>(keys.todos(tripId));
      if (before)
        client.setQueryData<Todos>(keys.todos(tripId), {
          ...before,
          manual: before.manual.map((t) => (t.id === id ? { ...t, done } : t)),
        });
      return { before };
    },
    onError: (_error, _vars, context) => {
      if (context?.before) client.setQueryData(keys.todos(tripId), context.before);
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.todos(tripId) }),
  });
}

export function useCreateTodo(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { title: string; linkType: "destination" | "idea"; linkId: string }) =>
      okBody(await tripApi.todos.$post({ param: { tripId }, json: input })),
    onSettled: () => client.invalidateQueries({ queryKey: keys.todos(tripId) }),
  });
}

/** Saving to the Inbox works offline (decision 35): queued, and shown in the list at once. */
const createInboxItem = defineOfflineMutation("inbox.create", {
  mutationFn: async ({ tripId, ...json }: { tripId: string } & InboxInput, init) =>
    okBody(await tripApi.inbox.$post({ param: { tripId }, json }, init)),
  describe: (item) => `Save “${item.url ?? item.title ?? item.text ?? "an item"}” to the Inbox`,
  onSettled: (client, { tripId }) => client.invalidateQueries({ queryKey: keys.inbox(tripId) }),
});

export function useCreateInboxItem(tripId: string) {
  const client = useQueryClient();
  return useOfflineMutation(
    createInboxItem,
    { tripId },
    {
      onMutate: async (input) => {
        await client.cancelQueries({ queryKey: keys.inbox(tripId) });
        const before = client.getQueryData<InboxItem[]>(keys.inbox(tripId));
        if (before && input.id && !before.some((i) => i.id === input.id)) {
          const item = {
            url: null,
            title: null,
            text: null,
            destinationHintId: null,
            convertedIdeaId: null,
            createdAt: new Date().toISOString(),
            ...input,
            id: input.id,
          } satisfies InboxItem;
          client.setQueryData<InboxItem[]>(keys.inbox(tripId), [item, ...before]);
        }
        return { before };
      },
      onError: (_error, _vars, context) => {
        if (context?.before) client.setQueryData(keys.inbox(tripId), context.before);
      },
    },
  );
}

export function useDeleteInboxItem(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await tripApi.inbox[":id"].$delete({ param: { tripId, id } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    },
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: keys.inbox(tripId) });
      const before = client.getQueryData<InboxItem[]>(keys.inbox(tripId));
      if (before)
        client.setQueryData<InboxItem[]>(
          keys.inbox(tripId),
          before.filter((i) => i.id !== id),
        );
      return { before };
    },
    onError: (_error, _id, context) => {
      if (context?.before) client.setQueryData(keys.inbox(tripId), context.before);
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.inbox(tripId) }),
  });
}

/** Turns an Inbox item into an Idea. */
export function useConvertInboxItem(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string; input: InboxConvertInput }) =>
      okBody(await tripApi.inbox[":id"].convert.$post({ param: { tripId, id }, json: input })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.inbox(tripId) }),
        client.invalidateQueries({ queryKey: keys.ideas(tripId) }),
      ]),
  });
}
