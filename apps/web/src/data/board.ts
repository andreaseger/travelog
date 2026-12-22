import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ClientResponse, InferRequestType, InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { defineOfflineMutation, useOfflineMutation } from "./offline.ts";
import { ok } from "./trip.ts";

const tripApi = api.api.trips[":tripId"];

export type DestinationDetail = InferResponseType<(typeof tripApi.destinations)[":id"]["$get"], 200>;
export type Idea = InferResponseType<(typeof tripApi.destinations)[":id"]["ideas"]["$get"], 200>[number];
export type Visit = Idea["visits"][number];
export type IdeaInput = InferRequestType<(typeof tripApi.destinations)[":id"]["ideas"]["$post"]>["json"];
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
  ideas: (tripId: string, destinationId: string) => ["trip", tripId, "ideas", destinationId] as const,
  todos: (tripId: string) => ["trip", tripId, "todos"] as const,
  inbox: (tripId: string) => ["trip", tripId, "inbox"] as const,
};

/** A Destination with its notes and the Day Trips planned from it. */
export const destinationQuery = (tripId: string, id: string) =>
  queryOptions({
    queryKey: keys.destination(tripId, id),
    queryFn: async () =>
      (await ok(await tripApi.destinations[":id"].$get({ param: { tripId, id } }))) as DestinationDetail,
  });

/** A Destination's Ideas, each with its Visit badges. */
export const ideasQuery = (tripId: string, destinationId: string) =>
  queryOptions({
    queryKey: keys.ideas(tripId, destinationId),
    queryFn: async () =>
      (await ok(
        await tripApi.destinations[":id"].ideas.$get({ param: { tripId, id: destinationId } }),
      )) as Idea[],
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
export const useIdeas = (tripId: string, destinationId: string) =>
  useQuery(ideasQuery(tripId, destinationId));
export const useTodos = (tripId: string) => useQuery(todosQuery(tripId));
export const useInbox = (tripId: string) => useQuery(inboxQuery(tripId));

/** Changes a Destination's cached Ideas; returns the previous list to roll back to. */
function patchIdeas(
  client: QueryClient,
  tripId: string,
  destinationId: string,
  change: (ideas: Idea[]) => Idea[],
) {
  const key = keys.ideas(tripId, destinationId);
  const before = client.getQueryData<Idea[]>(key);
  if (before) client.setQueryData<Idea[]>(key, change(before));
  return before;
}

/**
 * Puts a just created Idea into its cached list, so a Visit added right after finds it there
 * (the add shows at once) without waiting for the list to load again.
 */
export function keepNewIdea(client: QueryClient, tripId: string, idea: Omit<Idea, "visits">) {
  client.setQueryData<Idea[]>(keys.ideas(tripId, idea.destinationId), (ideas) =>
    ideas && !ideas.some((i) => i.id === idea.id) ? [...ideas, { ...idea, visits: [] }] : ideas,
  );
}

/** Creates an Idea (with a client-made id) or changes one. */
export function useSaveIdea(tripId: string, destinationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input, isNew }: { id: string; input: IdeaInput; isNew: boolean }) =>
      isNew
        ? okBody(
            await tripApi.destinations[":id"].ideas.$post({
              param: { tripId, id: destinationId },
              json: { ...input, id },
            }),
          )
        : okBody(await tripApi.ideas[":id"].$patch({ param: { tripId, id }, json: input })),
    onSuccess: (idea) => keepNewIdea(client, tripId, idea),
    onSettled: (_idea, _error, { isNew }) => {
      void client.invalidateQueries({ queryKey: keys.ideas(tripId, destinationId) });
      // The Day Plans show the Idea's name, place and duration.
      if (!isNew) void client.invalidateQueries({ queryKey: ["trip", tripId, "day"] });
    },
  });
}

/** Deletes an Idea and its Visits. */
export function useDeleteIdea(tripId: string, destinationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await tripApi.ideas[":id"].$delete({ param: { tripId, id } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    },
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: keys.ideas(tripId, destinationId) });
      return {
        before: patchIdeas(client, tripId, destinationId, (ideas) => ideas.filter((i) => i.id !== id)),
      };
    },
    onError: (_error, _id, context) => {
      if (context?.before) client.setQueryData(keys.ideas(tripId, destinationId), context.before);
    },
    // Its Visits go too, so the Day Plans and the overview change with it.
    onSettled: () => client.invalidateQueries({ queryKey: ["trip", tripId] }),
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

/** Turns an Inbox item into an Idea of a Destination. */
export function useConvertInboxItem(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string; input: InboxConvertInput }) =>
      okBody(await tripApi.inbox[":id"].convert.$post({ param: { tripId, id }, json: input })),
    onSuccess: (result) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.inbox(tripId) }),
        client.invalidateQueries({ queryKey: keys.ideas(tripId, result.idea.destinationId) }),
      ]),
  });
}
