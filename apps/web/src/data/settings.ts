import { effectiveSettings, type OwnSettings, resolveSetting, type SettingKey } from "@travelog/domain/rules";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useToast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";
import { send, type TripPatch } from "./route.ts";
import { overviewQuery, type Overview } from "./trip.ts";

// The settings that inherit (domain rules/settings.ts): all Trips → Trip → Stop. A change shows at
// once, worked out with the same rule the server uses.

const tripApi = api.api.trips[":tripId"];

export type Defaults = InferResponseType<typeof api.api.defaults.$get, 200>;

/** What is set for all Trips, and which Trips have values of their own. */
export const defaultsQuery = queryOptions({
  queryKey: ["defaults"],
  queryFn: () => send(api.api.defaults.$get()),
});

/** How the API takes settings: Home as its two parts, null to inherit. */
function patchOf({ home, ...rest }: OwnSettings): Omit<TripPatch, "moveEverything"> {
  if (home === undefined) return rest;
  return { ...rest, homeName: home?.name ?? null, homeTimeZone: home?.timeZone ?? null };
}

/** The overview as it is once its Trip, or one of its Destinations, sets something else itself. */
export function withOwnSettings(
  overview: Overview,
  change: { trip: OwnSettings } | { destinationId: string; own: OwnSettings },
): Overview {
  const { allTrips } = overview.settings;
  const trip = "trip" in change ? { ...overview.settings.trip, ...change.trip } : overview.settings.trip;
  const { home, ...values } = effectiveSettings({ allTrips, trip });
  return {
    ...overview,
    settings: { ...overview.settings, trip },
    trip: { ...overview.trip, ...values, homeName: home.name, homeTimeZone: home.timeZone },
    destinations: overview.destinations.map((d) => {
      const own = "own" in change && change.destinationId === d.id ? { ...d.own, ...change.own } : d.own;
      const levels = { allTrips, trip, stop: own };
      return {
        ...d,
        own: { reachKm: own.reachKm ?? null, currency: own.currency ?? null },
        reachKm: resolveSetting("reachKm", levels).value,
        currency: resolveSetting("currency", levels).value,
      };
    }),
  };
}

/** Changes a Trip's own settings; null inherits again. */
export function useSetTripSettings(tripId: string) {
  return useOverviewChange(
    tripId,
    (own: OwnSettings) => send(tripApi.$patch({ param: { tripId }, json: patchOf(own) })),
    (overview, own) => withOwnSettings(overview, { trip: own }),
    "Saved for this Trip",
  );
}

/** Changes a Stop's own settings, kept on its Destination. The lists and the ring follow at once. */
export function useSetStopSettings(tripId: string) {
  return useOverviewChange(
    tripId,
    ({ id, own }: { id: string; own: Pick<OwnSettings, "reachKm" | "currency"> }) =>
      send(tripApi.destinations[":id"].$patch({ param: { tripId, id }, json: own })),
    (overview, { id, own }) => withOwnSettings(overview, { destinationId: id, own }),
  );
}

/** Changes a Destination's local name, or hides it. */
export function useSetLocalName(tripId: string) {
  type Name = { localName: string | null; lang: string | null; localNameHidden: boolean };
  return useOverviewChange(
    tripId,
    ({ id, name }: { id: string; name: Name }) =>
      send(tripApi.destinations[":id"].$patch({ param: { tripId, id }, json: name })),
    (overview, { id, name }) => ({
      ...overview,
      destinations: overview.destinations.map((d) => (d.id === id ? { ...d, ...name } : d)),
    }),
  );
}

/** Accepts what is offered for a country new to the Trip, or turns it down for good. */
export function useAnswerSuggestion(tripId: string) {
  return useOverviewChange(
    tripId,
    (json: { countryCode: string; accept: boolean }) =>
      send(tripApi.suggestion.$post({ param: { tripId }, json })),
    (overview) => ({ ...overview, suggestion: null }),
  );
}

function useOverviewChange<V, R>(
  tripId: string,
  mutationFn: (vars: V) => Promise<R>,
  change: (overview: Overview, vars: V) => Overview,
  saved?: string,
) {
  const client = useQueryClient();
  const toast = useToast();
  const { queryKey } = overviewQuery(tripId);
  return useMutation({
    mutationFn,
    onMutate: async (vars) => {
      await client.cancelQueries({ queryKey });
      const before = client.getQueryData(queryKey);
      if (before) client.setQueryData(queryKey, change(before, vars));
      return { before };
    },
    onSuccess: () => saved && toast.show({ message: saved }),
    onError: (error: Error, _vars, context) => {
      if (context?.before) client.setQueryData(queryKey, context.before);
      toast.show({ message: error.message });
    },
    // The day start moves every Day Plan, the distance the Conflicts, a currency the sums.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["trip", tripId] }),
        client.invalidateQueries({ queryKey: defaultsQuery.queryKey }),
      ]),
  });
}

/** Changes the defaults for all Trips; null goes back to what the app comes with. */
export function useSetDefaults() {
  const client = useQueryClient();
  const toast = useToast();
  const { queryKey } = defaultsQuery;
  return useMutation({
    mutationFn: (own: OwnSettings) => send(api.api.defaults.$patch({ json: patchOf(own) })),
    onMutate: async (own) => {
      await client.cancelQueries({ queryKey });
      const before = client.getQueryData(queryKey);
      if (before) client.setQueryData(queryKey, { ...before, own: { ...before.own, ...own } });
      return { before };
    },
    onSuccess: () => toast.show({ message: "Saved for all Trips" }),
    onError: (error: Error, _own, context) => {
      if (context?.before) client.setQueryData(queryKey, context.before);
      toast.show({ message: error.message });
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey }),
        // Any Trip may inherit it.
        client.invalidateQueries({ queryKey: ["trip"] }),
      ]),
  });
}

/** Whether a level sets anything itself. */
export const setsAnything = (own: OwnSettings) =>
  (Object.keys(own) as SettingKey[]).some((key) => own[key] !== null && own[key] !== undefined);

/**
 * The latest known exchange rates, as units per euro. Good enough to say about how much a price is;
 * kept for offline use like every query.
 */
export const ratesQuery = queryOptions({
  queryKey: ["rates"],
  queryFn: () => send(api.api.rates.$get()),
  staleTime: 6 * 60 * 60_000,
});

export function useRates() {
  return useQuery(ratesQuery).data?.perEuro;
}
