import { fetchJson } from "./http.ts";
import { resolveLinkWithSearch } from "./maps-link.ts";
import {
  IntegrationError,
  type LatLng,
  type LookupOptions,
  type OpeningHours,
  type PlaceBasics,
  type PlaceDetails,
  type PlaceProvider,
  type PlaceRef,
  type PlaceSummary,
} from "./types.ts";

// Google Places API (New). Field masks are kept to what we use, since the mask decides the price:
// - search: Text Search Pro (displayName is a Pro field)
// - autocomplete: Autocomplete requests (no field mask needed; a session token groups them)
// - basics (making an Idea): Place Details Pro
// - details (shown live, with opening hours): Place Details Enterprise
// - area (making a Destination from a city suggestion): Place Details Essentials
// - coordinates (the 30-day refresh, a Stay from a suggestion): Place Details Essentials

const BASE = "https://places.googleapis.com/v1";
const SERVICE = "Google Places";
/** How far "near" pulls results, in metres (Google allows up to 50 km). */
const BIAS_RADIUS_M = 15_000;

const SEARCH_MASK = "places.id,places.displayName,places.formattedAddress,places.location,places.types";
const AUTOCOMPLETE_MASK =
  "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types";
const BASICS_MASK = "id,displayName,location,types,primaryType";
const DETAILS_MASK = `${BASICS_MASK},formattedAddress,googleMapsUri,regularOpeningHours,utcOffsetMinutes`;
const AREA_MASK = "id,location,types,addressComponents";
const COORDINATES_MASK = "id,location";

type GLatLng = { latitude: number; longitude: number };
type GDayTime = { day: number; hour: number; minute: number };
type GPlace = {
  id: string;
  displayName?: { text: string; languageCode?: string };
  formattedAddress?: string;
  location?: GLatLng;
  types?: string[];
  primaryType?: string;
  googleMapsUri?: string;
  regularOpeningHours?: {
    weekdayDescriptions?: string[];
    periods?: { open: GDayTime; close?: GDayTime }[];
  };
  utcOffsetMinutes?: number;
  addressComponents?: { longText?: string; shortText?: string; types?: string[] }[];
};
type GAutocomplete = {
  suggestions?: {
    placePrediction?: {
      placeId: string;
      structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
      types?: string[];
    };
  }[];
};

const toLatLng = (l: GLatLng | undefined): LatLng | null =>
  l ? { lat: l.latitude, lng: l.longitude } : null;

const bias = (near: LatLng | undefined) =>
  near
    ? {
        locationBias: {
          circle: { center: { latitude: near.lat, longitude: near.lng }, radius: BIAS_RADIUS_M },
        },
      }
    : {};

function hoursOf(h: GPlace["regularOpeningHours"]): OpeningHours | null {
  if (!h) return null;
  const dayTime = (t: GDayTime) => ({ day: t.day, hour: t.hour, minute: t.minute });
  return {
    weekdayDescriptions: h.weekdayDescriptions ?? [],
    periods: (h.periods ?? []).map((p) => ({
      open: dayTime(p.open),
      close: p.close ? dayTime(p.close) : null,
    })),
  };
}

export function createGooglePlaces(apiKey: string, fetchFn: typeof fetch = fetch): PlaceProvider {
  const ref = (id: string): PlaceRef => `google:${id}`;
  const idOf = (placeRef: PlaceRef) => {
    if (!placeRef.startsWith("google:")) throw new IntegrationError(`Not a Google place: ${placeRef}`);
    return encodeURIComponent(placeRef.slice("google:".length));
  };
  const headers = (mask: string) => ({
    "content-type": "application/json",
    "x-goog-api-key": apiKey,
    "x-goog-fieldmask": mask,
  });
  const post = <T>(path: string, mask: string, body: unknown) =>
    fetchJson<T>(fetchFn, SERVICE, `${BASE}/${path}`, {
      method: "POST",
      headers: headers(mask),
      body: JSON.stringify(body),
    });
  const get = (placeRef: PlaceRef, mask: string, options: LookupOptions = {}) => {
    const query = new URLSearchParams({ languageCode: options.language ?? "en" });
    if (options.session) query.set("sessionToken", options.session);
    return fetchJson<GPlace>(fetchFn, SERVICE, `${BASE}/places/${idOf(placeRef)}?${query}`, {
      headers: headers(mask),
    });
  };
  const basicsOf = (p: GPlace): PlaceBasics => ({
    ref: ref(p.id),
    name: p.displayName?.text ?? "",
    location: toLatLng(p.location),
    types: p.types ?? [],
    primaryType: p.primaryType ?? null,
  });

  const search = async (query: string, near?: LatLng): Promise<PlaceSummary[]> => {
    const res = await post<{ places?: GPlace[] }>("places:searchText", SEARCH_MASK, {
      textQuery: query,
      languageCode: "en",
      pageSize: 10,
      ...bias(near),
    });
    return (res.places ?? []).map((p) => ({
      ref: ref(p.id),
      name: p.displayName?.text ?? "",
      address: p.formattedAddress ?? null,
      location: toLatLng(p.location),
      types: p.types ?? [],
    }));
  };

  return {
    id: "google",
    search,

    async autocomplete(input, session, near, types) {
      const res = await post<GAutocomplete>("places:autocomplete", AUTOCOMPLETE_MASK, {
        input,
        sessionToken: session,
        languageCode: "en",
        ...(types?.length ? { includedPrimaryTypes: types } : {}),
        ...bias(near),
      });
      return (res.suggestions ?? []).flatMap(({ placePrediction: p }) =>
        p
          ? [
              {
                ref: ref(p.placeId),
                mainText: p.structuredFormat?.mainText?.text ?? "",
                secondaryText: p.structuredFormat?.secondaryText?.text ?? null,
                types: p.types ?? [],
              },
            ]
          : [],
      );
    },

    async details(placeRef, options) {
      const p = await get(placeRef, DETAILS_MASK, options);
      return {
        ...basicsOf(p),
        address: p.formattedAddress ?? null,
        googleMapsUri: p.googleMapsUri ?? null,
        openingHours: hoursOf(p.regularOpeningHours),
        utcOffsetMinutes: p.utcOffsetMinutes ?? null,
      } satisfies PlaceDetails;
    },

    async basics(placeRef, options) {
      return basicsOf(await get(placeRef, BASICS_MASK, options));
    },

    async area(placeRef, options) {
      const p = await get(placeRef, AREA_MASK, options);
      const parts = p.addressComponents ?? [];
      // The place itself is the address part that shares one of its types (locality, …).
      const own = new Set((p.types ?? []).filter((t) => t !== "political"));
      return {
        ref: ref(p.id),
        location: toLatLng(p.location),
        countryCode: parts.find((c) => c.types?.includes("country"))?.shortText ?? null,
        name: parts.find((c) => c.types?.some((t) => own.has(t)))?.longText ?? null,
      };
    },

    async coordinates(placeRef, options) {
      try {
        return toLatLng((await get(placeRef, COORDINATES_MASK, options)).location);
      } catch (err) {
        // A place that closed or merged: its id is gone.
        if (err instanceof IntegrationError && err.upstreamStatus === 404) return null;
        throw err;
      }
    },

    resolveLink: (url) => resolveLinkWithSearch(url, fetchFn, search),
  };
}
