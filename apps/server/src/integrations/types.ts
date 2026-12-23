import type { HopMode } from "@travelog/domain/schema";

// Our own interfaces to outside services (ADR 0002, 0005), so sources can be swapped or combined
// (OpenStreetMap first, Google for the gaps, see place-stack.ts) without touching the services or the domain model. Coordinates are always
// WGS-84; a provider with an offset system converts at the edge of its own adapter.

export type LatLng = { lat: number; lng: number };

/** A provider's place reference, "provider:id", e.g. "google:ChIJ…" or "osm:N1412130063". */
export type PlaceRef = string;

export type PlaceSummary = {
  ref: PlaceRef;
  name: string;
  address: string | null;
  location: LatLng | null;
  types: string[];
};

export type PlaceSuggestion = {
  ref: PlaceRef;
  /** The place's name, e.g. "Gyeongbokgung Palace". */
  mainText: string;
  /** Where it is, e.g. "Sejong-daero, Jongno District, Seoul". */
  secondaryText: string | null;
  types: string[];
  /** Where it is, when the source says so with the suggestion (Google doesn't). */
  location?: LatLng | null;
};

/** What a search is for: anything, somewhere to sleep, or a town or area for a Destination. */
export type PlaceKind = "any" | "lodging" | "area";
/** Which sources a search asks: open data with Google for the gaps, or Google only. */
export type PlaceSource = "auto" | "google";

/** What is needed to make an Idea from a place: no address, hours or ratings. */
export type PlaceBasics = {
  ref: PlaceRef;
  name: string;
  location: LatLng | null;
  types: string[];
  primaryType: string | null;
};

export type OpeningHours = {
  /**
   * Human-readable: one line per weekday from Google ("Monday: 9:00 AM – 6:00 PM"), or the rules
   * as OpenStreetMap writes them ("Mo-Fr 09:00-18:00").
   */
  weekdayDescriptions: string[];
  /** Machine-readable periods; day 0 is Sunday. A missing close means open 24 hours. Google only. */
  periods: { open: DayTime; close: DayTime | null }[];
};
export type DayTime = { day: number; hour: number; minute: number };

/** Where a place is, for naming a Destination: the cheapest lookup that has the country. */
export type PlaceArea = {
  ref: PlaceRef;
  location: LatLng | null;
  /** ISO 3166-1 alpha-2, e.g. "CN". */
  countryCode: string | null;
  /** The place's own name in the asked language (from its address), e.g. 平遥县 for "zh-CN". */
  name: string | null;
};

/** Everything a source knows about a place; kept on the server once fetched (ADR 0005). */
export type PlaceDetails = PlaceBasics & {
  address: string | null;
  googleMapsUri: string | null;
  openingHours: OpeningHours | null;
  utcOffsetMinutes: number | null;
  website: string | null;
  phone: string | null;
};

/** What a pasted map link points at: a place, a spot, or both. */
export type LinkTarget = {
  ref?: PlaceRef;
  location?: LatLng;
  /** The name or search text in the link, e.g. "Tsukiji Outer Market". */
  name?: string;
};

export type LookupOptions = {
  /** BCP 47 language for names, e.g. "ja" for the local name. */
  language?: string;
  /** Autocomplete session token: the details call that ends a session is billed with it. */
  session?: string;
};

export interface PlaceProvider {
  /** Whether a ref is one of this provider's, e.g. "google:…". */
  owns(ref: PlaceRef): boolean;
  search(query: string, near?: LatLng): Promise<PlaceSummary[]>;
  autocomplete(
    input: string,
    session: string,
    near?: LatLng,
    kind?: PlaceKind,
    source?: PlaceSource,
  ): Promise<PlaceSuggestion[]>;
  /** Details for showing (name, address, opening hours…). */
  details(ref: PlaceRef, options?: LookupOptions): Promise<PlaceDetails>;
  /** The cheaper subset needed to create an Idea. */
  basics(ref: PlaceRef, options?: LookupOptions): Promise<PlaceBasics>;
  /** Coordinates, country and local name, to make a Destination from a city suggestion. */
  area(ref: PlaceRef, options?: LookupOptions): Promise<PlaceArea>;
  /**
   * Coordinates only (a Stay picked from a suggestion, whose `session` it ends, or a ref saved
   * without them); null when the place no longer exists.
   */
  coordinates(ref: PlaceRef, options?: LookupOptions): Promise<LatLng | null>;
  /** Resolves a pasted map link; null when it points at nothing usable. */
  resolveLink(url: string): Promise<LinkTarget | null>;
}

export type RouteResult = { minutes: number; meters: number | null };

export type RoutePair = {
  from: LatLng;
  to: LatLng;
  /** Wanted departure (UTC), used for transit timetables. */
  departAt?: Date;
};

/** Where a Hop's travel time came from, as kept in the route cache. */
export type RouteSource = "google" | "valhalla";

export interface RoutesProvider {
  readonly source: RouteSource;
  /** Whether it can answer for this mode at all; the others keep their distance estimate. */
  supports(mode: HopMode): boolean;
  /** One result per pair, in order; null where the provider has no route in that mode. */
  durations(pairs: RoutePair[], mode: HopMode): Promise<(RouteResult | null)[]>;
}

export type TransitMode = "subway" | "light_rail" | "monorail" | "tram";

/** A line of a city's public transport, as it is drawn on the map: one path where its tracks run side by side. */
export type TransitLine = {
  mode: TransitMode;
  /** What stands on its signs, e.g. "M" or "2". */
  ref: string | null;
  name: string | null;
  /** `#rrggbb`, checked. */
  colour: string | null;
  /** Longitude first, as in GeoJSON. */
  paths: [number, number][][];
};

export interface TransitLinesProvider {
  /** The lines in and around a city, for the map layer "Public transport"; none is an answer too. */
  linesAround(at: LatLng): Promise<TransitLine[]>;
}

export type EurRate = {
  /** Units of the currency per euro. */
  rate: number;
  /** The day the rate is from (the last working day on or before the asked date). */
  date: string;
};

export interface RatesProvider {
  /** Euro rates on a date for the given currencies; a currency without a rate is left out. */
  eurRates(date: string, currencies: string[]): Promise<Record<string, EurRate>>;
}

/** Outside services the app uses; null when not configured (the app keeps working without them). */
export type Integrations = {
  places: PlaceProvider | null;
  /** Every source of travel times, the preferred one first: each mode goes to the first that supports it. */
  routes: RoutesProvider[];
  rates: RatesProvider | null;
  transit: TransitLinesProvider | null;
  /** Used to follow short links (maps.app.goo.gl) even without a place provider. */
  fetch: typeof fetch;
};

/** A provider failed or answered with an error: 502 for the client, 503 when not configured. */
export class IntegrationError extends Error {
  constructor(
    message: string,
    readonly status: 502 | 503 = 502,
    /** The HTTP status the provider answered with, when it answered. */
    readonly upstreamStatus?: number,
  ) {
    super(message);
  }
}

/** After a refusal a provider is left alone this long instead of failing every request. */
export const REFUSAL_PAUSE_MS = 60 * 60_000;

/** The provider won't answer for now: its quota is used up, or it no longer accepts the key. */
export function isRefusal(err: unknown): boolean {
  if (!(err instanceof IntegrationError)) return false;
  const status = err.upstreamStatus;
  return (
    status === 429 || status === 401 || status === 403 || (status === 400 && /API key/i.test(err.message))
  );
}
