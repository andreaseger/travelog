import type { HopMode } from "@travelog/domain/schema";
import { resolveLinkWithSearch } from "./maps-link.ts";
import {
  IntegrationError,
  type EurRate,
  type LatLng,
  type OpeningHours,
  type PlaceDetails,
  type PlaceProvider,
  type RatesProvider,
  type RoutePair,
  type RouteResult,
  type RoutesProvider,
} from "./types.ts";

// In-memory providers for tests (and for running the app without Google). They behave like the
// real adapters and record every call, so tests can check what was asked and how often.

export type FakePlace = {
  ref: string;
  name: string;
  /** Names by language, e.g. { ja: "築地場外市場" }. */
  localNames?: Record<string, string>;
  location: LatLng | null;
  types?: string[];
  primaryType?: string | null;
  address?: string | null;
  /** ISO country code, e.g. "CN". */
  countryCode?: string | null;
  openingHours?: OpeningHours | null;
};

export type FakePlaces = PlaceProvider & {
  places: Map<string, FakePlace>;
  calls: { method: string; arg: string }[];
  /** Every Autocomplete request in full: where it was biased to and which types it asked for. */
  autocompletes: { input: string; session: string; near?: LatLng; types?: string[] }[];
};

/** Places matched by a case-insensitive substring of the name. Short links resolve via `links`. */
export function fakePlaces(places: FakePlace[], links: Record<string, string> = {}): FakePlaces {
  const byRef = new Map(places.map((p) => [p.ref, p]));
  const calls: { method: string; arg: string }[] = [];
  const autocompletes: FakePlaces["autocompletes"] = [];
  const find = (ref: string) => {
    const place = byRef.get(ref);
    if (!place) throw new IntegrationError(`Google Places answered 404: ${ref} not found`, 502, 404);
    return place;
  };
  const match = (query: string) => {
    const q = query.toLowerCase();
    return [...byRef.values()]
      .filter((p) => p.name.toLowerCase().includes(q))
      .map((p) => ({
        ref: p.ref,
        name: p.name,
        address: p.address ?? null,
        location: p.location,
        types: p.types ?? [],
      }));
  };
  const search = async (query: string) => {
    calls.push({ method: "search", arg: query });
    return match(query);
  };
  const nameIn = (p: FakePlace, language?: string) => (language && p.localNames?.[language]) || p.name;
  return {
    id: "google",
    places: byRef,
    calls,
    autocompletes,
    search,
    async autocomplete(input, session, near, types) {
      calls.push({ method: "autocomplete", arg: input });
      autocompletes.push({ input, session, near, types });
      return match(input)
        .filter((p) => !types?.length || p.types.some((t) => types.includes(t)))
        .map((p) => ({
          ref: p.ref,
          mainText: p.name,
          secondaryText: p.address,
          types: p.types,
        }));
    },
    async details(ref, options = {}) {
      calls.push({ method: "details", arg: ref });
      const p = find(ref);
      return {
        ref: p.ref,
        name: nameIn(p, options.language),
        location: p.location,
        types: p.types ?? [],
        primaryType: p.primaryType ?? null,
        address: p.address ?? null,
        googleMapsUri: `https://maps.google.com/?q=place_id:${p.ref.slice("google:".length)}`,
        openingHours: p.openingHours ?? null,
        utcOffsetMinutes: null,
      } satisfies PlaceDetails;
    },
    async basics(ref, options = {}) {
      calls.push({ method: "basics", arg: ref });
      const p = find(ref);
      return {
        ref: p.ref,
        name: nameIn(p, options.language),
        location: p.location,
        types: p.types ?? [],
        primaryType: p.primaryType ?? null,
      };
    },
    async area(ref, options = {}) {
      calls.push({ method: "area", arg: ref });
      const p = find(ref);
      return {
        ref: p.ref,
        location: p.location,
        countryCode: p.countryCode ?? null,
        name: nameIn(p, options.language),
      };
    },
    async coordinates(ref) {
      calls.push({ method: "coordinates", arg: ref });
      return byRef.get(ref)?.location ?? null;
    },
    resolveLink: (url) => resolveLinkWithSearch(url, fakeFetch(links), search),
  };
}

/** A fetch that answers each listed URL with a redirect to its target, and 404 otherwise. */
export function fakeFetch(redirects: Record<string, string>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : input.toString();
    const location = redirects[url];
    return location
      ? new Response(null, { status: 302, headers: { location } })
      : new Response("not found", { status: 404 });
  }) as typeof fetch;
}

export type FakeRoutes = RoutesProvider & { calls: { mode: HopMode; pairs: RoutePair[] }[] };

/** Answers every pair with `answer(pair, mode)`; null means "no route in this mode". */
export function fakeRoutes(answer: (pair: RoutePair, mode: HopMode) => RouteResult | null): FakeRoutes {
  const calls: { mode: HopMode; pairs: RoutePair[] }[] = [];
  return {
    calls,
    async durations(pairs, mode) {
      calls.push({ mode, pairs });
      return pairs.map((p) => answer(p, mode));
    },
  };
}

export type FakeRates = RatesProvider & { calls: { date: string; currencies: string[] }[] };

/** Rates per currency, the same on every date (`date` in the answer is the asked date). */
export function fakeRates(rates: Record<string, number>): FakeRates {
  const calls: { date: string; currencies: string[] }[] = [];
  return {
    calls,
    async eurRates(date, currencies) {
      calls.push({ date, currencies });
      const out: Record<string, EurRate> = {};
      for (const c of currencies) if (rates[c]) out[c] = { rate: rates[c], date };
      return out;
    },
  };
}
