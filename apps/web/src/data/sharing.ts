import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useToast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";
import { send } from "./route.ts";

// Who can see a Trip (Owner only): Co-editors and invites, the Share link and the ICS feed.

const sharingApi = api.api.trips[":tripId"].sharing;

export type Sharing = InferResponseType<typeof sharingApi.$get, 200>;
export type Member = Sharing["members"][number];
export type Invite = Sharing["invites"][number];
type Links = Pick<Sharing, "shareToken" | "shareUrl" | "icsUrl" | "icsVisits">;

export const sharingQuery = (tripId: string) =>
  queryOptions({
    queryKey: ["trip", tripId, "sharing"],
    queryFn: () => send(sharingApi.$get({ param: { tripId } })),
  });

export const useSharing = (tripId: string, { enabled = true }: { enabled?: boolean } = {}) =>
  useQuery({ ...sharingQuery(tripId), enabled });

/** Each change shows the server's message on failure; links come back in the answer, people are refetched. */
export function useSharingMutations(tripId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const param = { tripId };
  const key = sharingQuery(tripId).queryKey;
  const onError = (error: Error) => toast.show({ message: error.message });
  const setLinks = (links: Links) =>
    client.setQueryData<Sharing>(key, (before) => (before ? { ...before, ...links } : before));
  const refetch = () => client.invalidateQueries({ queryKey: key });

  return {
    invite: useMutation({
      mutationFn: (email: string) => send(sharingApi.members.$post({ param, json: { email } })),
      onSuccess: refetch,
      onError,
    }),
    removeMember: useMutation({
      mutationFn: (userId: string) =>
        send(sharingApi.members[":userId"].$delete({ param: { ...param, userId } })),
      onSuccess: refetch,
      onError,
    }),
    withdrawInvite: useMutation({
      mutationFn: (id: string) => send(sharingApi.invites[":id"].$delete({ param: { ...param, id } })),
      onSuccess: refetch,
      onError,
    }),
    enableLink: useMutation({
      mutationFn: () => send(sharingApi.link.$post({ param })),
      onSuccess: setLinks,
      onError,
    }),
    revokeLink: useMutation({
      mutationFn: () => send(sharingApi.link.$delete({ param })),
      onSuccess: setLinks,
      onError,
    }),
    icsVisits: useMutation({
      mutationFn: (visits: boolean) => send(sharingApi.ics.$patch({ param, json: { visits } })),
      onSuccess: setLinks,
      onError,
    }),
    rotateIcs: useMutation({
      mutationFn: () => send(sharingApi.ics.rotate.$post({ param })),
      onSuccess: setLinks,
      onError,
    }),
  };
}
