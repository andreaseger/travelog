import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { send } from "./route.ts";

// City suggestions for naming a Destination or Home, from the server's bundled GeoNames list and,
// when that list misses a place, from the place search (ADR 0005). They are only
// useful while typing, so they live under the "live" key prefix, which the offline copy leaves
// out. Offline the queries pause and the name field is plain text.

const citiesApi = api.api.places.cities;

type Search = InferResponseType<typeof citiesApi.$get, 200>;
export type City = Search["cities"][number];
/** A suggestion from the place search; `pickPlaceCity` turns it into a City. */
export type PlaceCity = Search["places"][number];

/** The place search is asked from this many letters on (the server checks too). */
const PLACE_MIN_LENGTH = 3;

/** Cities whose English or local name starts with `q`, biggest first. */
export function useCitySuggestions(q: string, enabled: boolean) {
  const query = q.trim();
  return useQuery({
    queryKey: ["live", "cities", query],
    queryFn: async () => (await send(citiesApi.$get({ query: { q: query } }))).cities,
    enabled: enabled && query.length > 0,
    // The list only changes with a new server build.
    staleTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/**
 * The place search's suggestions for `q`, which the server only asks for when its list has no good match.
 * Keyed without the session, so the same text never asks twice in a few minutes.
 */
export function usePlaceCities(q: string, session: string, enabled: boolean) {
  const query = q.trim();
  return useQuery({
    queryKey: ["live", "cities", "places", query],
    queryFn: async () => {
      const { places, note } = await send(citiesApi.$get({ query: { q: query, session } }));
      return { q: query, places, note };
    },
    enabled: enabled && query.length >= PLACE_MIN_LENGTH,
    staleTime: 5 * 60_000,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/** The City for such a suggestion: one lookup on the server, which ends the session. */
export function pickPlaceCity(place: PlaceCity, session: string): Promise<City> {
  return send(
    citiesApi[":ref"].$get({
      param: { ref: place.ref },
      query: { name: place.name, country: place.countryCode ?? undefined, session },
    }),
  );
}

/** The listed city a spot on the map goes by (null far from all of them) and its time zone. */
export const cityNearQuery = (at: { lat: number; lng: number }) =>
  queryOptions({
    queryKey: ["live", "city-near", at.lat, at.lng],
    queryFn: () => send(citiesApi.near.$get({ query: { at: `${at.lat},${at.lng}` } })),
    staleTime: Infinity,
    retry: false,
  });
