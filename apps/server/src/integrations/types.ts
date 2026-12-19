import type { HopMode } from "@travelog/domain/schema";

// Our own interfaces to outside services (ADR 0002), so a provider can be swapped (Google today,
// Amap or OSM later) without touching the services or the domain model. Coordinates are always
// WGS-84; a provider with an offset system converts at the edge of its own adapter.

export type LatLng = { lat: number; lng: number };

/** A provider's place reference, "provider:id", e.g. "google:ChIJ…". */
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
};

/** What is needed to make an Idea from a place: no address, hours or ratings. */
export type PlaceBasics = {
  ref: PlaceRef;
  name: string;
  location: LatLng | null;
  types: string[];
  primaryType: string | null;
};

export type OpeningHours = {
  /** Human-readable, one line per weekday, e.g. "Monday: 9:00 AM – 6:00 PM". */
  weekdayDescriptions: string[];
  /** Machine-readable periods; day 0 is Sunday. A missing close means open 24 hours. */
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

/** Live details: shown, never stored (except the ref and coordinates, see ADR 0002). */
export type PlaceDetails = PlaceBasics & {
  address: string | null;
  googleMapsUri: string | null;
  openingHours: OpeningHours | null;
  utcOffsetMinutes: number | null;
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
  /** The prefix of this provider's refs, e.g. "google". */
  readonly id: string;
  search(query: string, near?: LatLng): Promise<PlaceSummary[]>;
  /** `types` limits the suggestions to places of these primary types (at most five). */
  autocomplete(input: string, session: string, near?: LatLng, types?: string[]): Promise<PlaceSuggestion[]>;
  /** Live details for showing (name, address, opening hours…). */
  details(ref: PlaceRef, options?: LookupOptions): Promise<PlaceDetails>;
  /** The cheaper subset needed to create an Idea. */
  basics(ref: PlaceRef, options?: LookupOptions): Promise<PlaceBasics>;
  /** Coordinates, country and local name, to make a Destination from a city suggestion. */
  area(ref: PlaceRef, options?: LookupOptions): Promise<PlaceArea>;
  /**
   * Current coordinates only (the 30-day refresh, and a Stay picked from a suggestion, whose
   * `session` it ends); null when the place no longer exists.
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

export interface RoutesProvider {
  /** One result per pair, in order; null where the provider has no route in that mode. */
  durations(pairs: RoutePair[], mode: HopMode): Promise<(RouteResult | null)[]>;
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
  routes: RoutesProvider | null;
  rates: RatesProvider | null;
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
