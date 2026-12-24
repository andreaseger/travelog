import { queryOptions, type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { guessCategory } from "@travelog/domain/rules";
import type { InferRequestType, InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { useAppConfig } from "../lib/config.ts";
import { keepNewIdea } from "./board.ts";
import { send } from "./route.ts";

// Places, behind the server, which picks the source: open data first, Google for the gaps
// (ADR 0005). Suggestions live under the "live" key prefix, which the offline copy leaves out;
// details are kept, on the server and in the offline copy.

const placesApi = api.api.places;
const tripApi = api.api.trips[":tripId"];

export type PlaceSuggestion = InferResponseType<
  typeof placesApi.autocomplete.$get,
  200
>["suggestions"][number];
export type PlaceDetails = InferResponseType<(typeof placesApi)[":ref"]["$get"], 200>;
export type IdeaFromPlaceInput = InferRequestType<(typeof tripApi.ideas)["from-place"]["$post"]>["json"];

export type LatLng = { lat: number; lng: number };
const nearParam = (near: LatLng | null) => (near ? `${near.lat},${near.lng}` : undefined);

/** Is place search on? Pasted map links work without it. */
export function usePlacesEnabled() {
  const config = useAppConfig();
  return {
    enabled: config.data?.placesEnabled ?? false,
    /** Whether Google can be asked for what open data misses. */
    google: config.data?.googlePlaces ?? false,
    pending: config.isPending,
  };
}

/** Suggestions for what has been typed so far; every keystroke of one search shares `session`. */
export function useAutocomplete(
  input: string,
  session: string,
  near: LatLng | null,
  enabled: boolean,
  source: "auto" | "google" = "auto",
) {
  return useQuery({
    queryKey: ["live", "autocomplete", session, input, nearParam(near), source],
    queryFn: async () =>
      (await send(placesApi.autocomplete.$get({ query: { input, session, near: nearParam(near), source } })))
        .suggestions,
    enabled: enabled && input.trim().length >= 2,
    staleTime: 60_000,
    retry: false,
  });
}

/** Stay suggestions start here: shorter searches would spend the Autocomplete quota on noise. */
export const STAY_SEARCH_MIN = 3;

/**
 * Hotels and other lodging near a Destination for what has been typed so far; every keystroke of
 * one search shares `session`, which saving the Stay with a picked place ends.
 */
export function useStayPlaces(
  tripId: string,
  destinationId: string,
  input: string,
  session: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["live", "stay-places", destinationId, session, input],
    queryFn: async () =>
      (
        await send(
          tripApi.destinations[":id"]["stay-places"].$get({
            param: { tripId, id: destinationId },
            query: { input, session },
          }),
        )
      ).suggestions,
    enabled: enabled && input.trim().length >= STAY_SEARCH_MIN,
    staleTime: 60_000,
    retry: false,
  });
}

/** The typed client puts a path parameter in as it is, and a guide's ref has "/" and "#" in it. */
const refParam = (ref: string) => ({ ref: encodeURIComponent(ref) });

/** Details (address, opening hours, website) of an Idea's place, from our server's own copy. */
export const placeDetailsQuery = (ref: string, lang?: string | null) =>
  queryOptions({
    queryKey: ["place", ref, lang ?? ""],
    queryFn: () => send(placesApi[":ref"].$get({ param: refParam(ref), query: { lang: lang ?? undefined } })),
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });

/** Puts what the server knows about the places in and near a Destination into the offline copy, in one request. */
export async function keepPlaces(client: QueryClient, tripId: string, destinationId: string) {
  const { places } = await send(
    tripApi.destinations[":id"].places.$get({ param: { tripId, id: destinationId } }),
  );
  for (const place of places) client.setQueryData(placeDetailsQuery(place.ref).queryKey, place);
}

/** Where a place's details come from, for the credit its licence asks for. */
export const placeSourceName = (ref: string) =>
  ref.startsWith("osm:") ? "OpenStreetMap" : ref.startsWith("wikivoyage:") ? "Wikivoyage" : "Google";

export function usePlaceDetails(ref: string | null, lang?: string | null) {
  const { enabled } = usePlacesEnabled();
  return useQuery({ ...placeDetailsQuery(ref ?? "", lang), enabled: enabled && !!ref });
}

export type PickedPlace = {
  ref: string;
  name: string;
  localName: string | null;
  category: ReturnType<typeof guessCategory>;
  location: LatLng | null;
};

/**
 * What the add-Idea form needs from a picked suggestion: the name, the name in the Destination's
 * language (when that isn't English) and a category guessed from the place's types. The first
 * lookup closes the Autocomplete session.
 */
export async function pickPlace(ref: string, session: string, lang: string | null): Promise<PickedPlace> {
  const place = await send(placesApi[":ref"].$get({ param: refParam(ref), query: { session } }));
  const code = lang?.toLowerCase();
  const local =
    code && !code.startsWith("en")
      ? (await send(placesApi[":ref"].$get({ param: refParam(ref), query: { lang: code } }))).name
      : null;
  return {
    ref: place.ref,
    name: place.name,
    localName: local && local !== place.name ? local : null,
    category: guessCategory(place.primaryType, place.types),
    location: place.location,
  };
}

/** Creates an Idea from a picked place or a pasted map link; the server fills in what's left out. */
export function useIdeaFromPlace(tripId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (json: IdeaFromPlaceInput) =>
      send(tripApi.ideas["from-place"].$post({ param: { tripId }, json })),
    onSuccess: (idea) => keepNewIdea(client, tripId, idea),
    onSettled: () => client.invalidateQueries({ queryKey: ["trip", tripId, "ideas"] }),
  });
}
