import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferRequestType, InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { useAppConfig } from "../lib/config.ts";
import { allIdeasKey } from "./allIdeas.ts";
import { send } from "./route.ts";
import { tripsQuery } from "./trip.ts";

// Pictures from Unsplash (ADR 0011). The server asks for them, so its key never comes here, and only
// the id of the one picked goes back.

const tripPicture = api.api.trips[":tripId"].picture;
type Body = InferRequestType<typeof tripPicture.$put>["json"];
type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** What has a picture: something on a Trip, or one of All Ideas. */
export type PictureTarget =
  | ({ tripId: string } & Without<Body, "photoId">)
  | { of: "sharedIdea"; id: string };

export type FoundPicture = InferResponseType<typeof api.api.pictures.$get, 200>[number];

/** Whether the server can look for pictures. Those picked before show either way. */
export const usePicturesEnabled = () => useAppConfig().data?.picturesEnabled ?? false;

/** What a search finds. Each one counts at Unsplash, so it runs when asked for, not while typing. */
export const useFoundPictures = (text: string) =>
  useQuery({
    queryKey: ["live", "pictures", text],
    queryFn: text ? () => send(api.api.pictures.$get({ query: { q: text } })) : skipToken,
    staleTime: Infinity,
    retry: false,
  });

/** Gives something the photo with this id, or none with null. */
export function useSetPicture(target: PictureTarget) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (photoId: string | null) => {
      if (target.of === "sharedIdea")
        return send(api.api.ideas[":id"].picture.$put({ param: { id: target.id }, json: { photoId } })).then(
          () => {},
        );
      const { tripId, ...what } = target;
      await send(tripPicture.$put({ param: { tripId }, json: { ...what, photoId } }));
    },
    onSettled: () => {
      // Every Trip shows the same picture of an Idea.
      const shared = target.of === "idea" || target.of === "sharedIdea";
      return Promise.all([
        client.invalidateQueries({ queryKey: shared ? ["trip"] : ["trip", target.tripId] }),
        client.invalidateQueries({ queryKey: shared ? allIdeasKey : tripsQuery.queryKey }),
      ]);
    },
  });
}
