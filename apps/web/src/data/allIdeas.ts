import { queryOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { InferRequestType, InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { send } from "./route.ts";

// All Ideas (ADR 0010): everything saved on this server, whichever Trip it came from. Here an Idea
// goes by the id of its spot, which a Trip's own list has as `spotId`.

const ideasApi = api.api.ideas;

export type SharedIdea = InferResponseType<typeof ideasApi.$get, 200>[number];
export type SharedIdeaInput = InferRequestType<typeof ideasApi.$post>["json"];
export type SharedIdeaChange = InferRequestType<(typeof ideasApi)[":id"]["$patch"]>["json"];
export type SharedIdeaFromPlace = InferRequestType<(typeof ideasApi)["from-place"]["$post"]>["json"];

export const allIdeasKey = ["ideas"] as const;

export const allIdeasQuery = queryOptions({
  queryKey: allIdeasKey,
  queryFn: () => send(ideasApi.$get()),
});

/** Every Trip shows these Ideas, so all of them are loaded again when next seen. */
const refresh = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: allIdeasKey }),
    client.invalidateQueries({ queryKey: ["trip"] }),
  ]);

export function useAllIdeasMutations() {
  const client = useQueryClient();
  const onSettled = () => refresh(client);
  const keep = (idea: SharedIdea) =>
    client.setQueryData(
      allIdeasKey,
      (ideas: SharedIdea[] | undefined) =>
        ideas &&
        [...ideas.filter((i) => i.id !== idea.id), idea].sort((a, b) => a.name.localeCompare(b.name)),
    );
  return {
    create: useMutation({
      mutationFn: (json: SharedIdeaInput) => send(ideasApi.$post({ json })),
      onSuccess: keep,
      onSettled,
    }),
    createFromPlace: useMutation({
      mutationFn: (json: SharedIdeaFromPlace) => send(ideasApi["from-place"].$post({ json })),
      onSuccess: keep,
      onSettled,
    }),
    update: useMutation({
      mutationFn: ({ id, ...json }: { id: string } & SharedIdeaChange) =>
        send(ideasApi[":id"].$patch({ param: { id }, json })),
      onSuccess: keep,
      onSettled,
    }),
    remove: useMutation({
      mutationFn: (id: string) => send(ideasApi[":id"].$delete({ param: { id } })),
      onSuccess: (_answer, id) =>
        client.setQueryData(allIdeasKey, (ideas: SharedIdea[] | undefined) =>
          ideas?.filter((i) => i.id !== id),
        ),
      onSettled,
    }),
    merge: useMutation({
      mutationFn: ({ id, other }: { id: string; other: string }) =>
        send(ideasApi[":id"].merge.$post({ param: { id }, json: { other } })),
      onSettled,
    }),
    keepApart: useMutation({
      mutationFn: ({ id, other }: { id: string; other: string }) =>
        send(ideasApi[":id"]["keep-apart"].$post({ param: { id }, json: { other } })),
      onSettled,
    }),
  };
}
