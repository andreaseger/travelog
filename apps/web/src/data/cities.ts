import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { send } from "./route.ts";

// City suggestions for naming a Destination or Home, from the server's bundled GeoNames list.
// They are only useful while typing, so they live under the "live" key prefix, which the offline
// copy leaves out. Offline the query pauses and the name field is plain text.

const citiesApi = api.api.places.cities;

export type City = InferResponseType<typeof citiesApi.$get, 200>["cities"][number];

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
