import { fetchJson } from "./http.ts";
import { resolveLinkWithSearch } from "./maps-link.ts";
import { createPhoton } from "./photon.ts";
import {
  IntegrationError,
  type LatLng,
  type PlaceDetails,
  type PlaceKind,
  type PlaceProvider,
  type PlaceRef,
  type PlaceSummary,
  type SearchOptions,
} from "./types.ts";

// Places from OpenStreetMap (ODbL, may be stored). Search is Photon, which is made for typing
// ahead; details are Nominatim's lookup by OSM id, which has the tags: names in every language,
// opening hours, website, phone. Both are public servers that ask for restraint: Nominatim allows
// one request a second and no typing ahead, so it only gets the place someone picked or opened.
// How often Photon is asked is in photon.ts.

const NOMINATIM = "https://nominatim.openstreetmap.org/lookup";
const NOMINATIM_GAP_MS = 1100;
/** Long enough for the lookups around one pick (the place, then its local name). */
const LOOKUP_KEEP_MS = 10 * 60_000;

type PhotonFeature = {
  properties: {
    osm_type: "N" | "W" | "R";
    osm_id: number;
    osm_key: string;
    osm_value: string;
    name?: string;
    housenumber?: string;
    street?: string;
    locality?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
  };
  geometry: { coordinates: [lng: number, lat: number] };
};
type NominatimPlace = {
  osm_type: "node" | "way" | "relation";
  osm_id: number;
  lat: string;
  lon: string;
  category: string;
  type: string;
  name?: string;
  display_name: string;
  address?: { country_code?: string };
  extratags?: Record<string, string> | null;
  namedetails?: Record<string, string> | null;
};

/** Photon filters per kind of search. */
const FILTERS: Record<PlaceKind, string[][]> = {
  any: [],
  lodging: [
    ["osm_tag", "tourism:hotel"],
    ["osm_tag", "tourism:hostel"],
    ["osm_tag", "tourism:guest_house"],
    ["osm_tag", "tourism:motel"],
    ["osm_tag", "tourism:apartment"],
  ],
  area: [
    ["layer", "city"],
    ["layer", "district"],
    ["layer", "county"],
  ],
};

/** OSM tags → the type names our categories are guessed from (Google's Table A). */
const TAG_TYPES: Record<string, string> = {
  "amenity:restaurant": "restaurant",
  "amenity:fast_food": "restaurant",
  "amenity:food_court": "food",
  "amenity:cafe": "cafe",
  "amenity:bar": "bar",
  "amenity:pub": "bar",
  "amenity:nightclub": "night_club",
  "amenity:place_of_worship": "place_of_worship",
  "amenity:marketplace": "market",
  "building:temple": "place_of_worship",
  "building:shrine": "place_of_worship",
  "tourism:museum": "museum",
  "tourism:gallery": "art_gallery",
  "tourism:viewpoint": "observation_deck",
  "tourism:hotel": "hotel",
  "tourism:hostel": "hostel",
  "tourism:guest_house": "lodging",
  "tourism:motel": "lodging",
  "tourism:apartment": "lodging",
  "leisure:park": "park",
  "leisure:garden": "garden",
  "leisure:nature_reserve": "park",
  "boundary:national_park": "national_park",
  "natural:beach": "beach",
  "natural:peak": "hiking_area",
};
const typesOf = (key: string, value: string) => {
  const known = TAG_TYPES[`${key}:${value}`] ?? (key === "shop" ? "store" : undefined);
  return known && known !== value ? [known, value] : [value];
};

const TYPE_LETTER = { node: "N", way: "W", relation: "R" } as const;

export function createOsmPlaces(
  userAgent: string,
  fetchFn: typeof fetch = fetch,
  photonUrl?: string,
): PlaceProvider {
  const headers = { "user-agent": userAgent };
  const askPhoton = createPhoton<{ features: PhotonFeature[] }>(userAgent, fetchFn, photonUrl);

  const photon = async (query: string, near?: LatLng, kind: PlaceKind = "any", options?: SearchOptions) => {
    const params = new URLSearchParams([
      ["q", query],
      ["lang", "en"],
      ["limit", "8"],
      ...(near
        ? [
            ["lat", near.lat.toFixed(3)],
            ["lon", near.lng.toFixed(3)],
            ["zoom", "11"],
          ]
        : []),
      ...FILTERS[kind],
    ] as [string, string][]);
    const res = await askPhoton(params, options);
    return res.features.flatMap(({ properties: p, geometry }) => {
      if (!p.name) return [];
      const street = [p.housenumber, p.street].filter(Boolean).join(" ");
      const parts = [street, p.locality ?? p.district, p.city ?? p.county, p.state, p.country];
      return [
        {
          ref: `osm:${p.osm_type}${p.osm_id}`,
          name: p.name,
          address: [...new Set(parts.filter((x) => x && x !== p.name))].join(", ") || null,
          location: { lat: geometry.coordinates[1], lng: geometry.coordinates[0] },
          types: typesOf(p.osm_key, p.osm_value),
        } satisfies PlaceSummary,
      ];
    });
  };

  const kept = new Map<string, { at: number; place: Promise<NominatimPlace> }>();
  let queue: Promise<unknown> = Promise.resolve();
  /** One place by its OSM id, one request at a time and a second apart. */
  const lookup = (ref: PlaceRef): Promise<NominatimPlace> => {
    const id = /^osm:([NWR]\d+)$/.exec(ref)?.[1];
    if (!id) throw new IntegrationError(`Not an OpenStreetMap place: ${ref}`);
    for (const [key, k] of kept) if (Date.now() - k.at > LOOKUP_KEEP_MS) kept.delete(key);
    const found = kept.get(id);
    if (found) return found.place;
    const query = new URLSearchParams({
      osm_ids: id,
      format: "jsonv2",
      extratags: "1",
      namedetails: "1",
      addressdetails: "1",
      "accept-language": "en",
    });
    const place = queue.then(async () => {
      const [first] = await fetchJson<NominatimPlace[]>(fetchFn, "OpenStreetMap", `${NOMINATIM}?${query}`, {
        headers,
      });
      if (!first) throw new IntegrationError(`OpenStreetMap has no ${id} any more`, 502, 404);
      return first;
    });
    queue = place.then(
      () => Bun.sleep(NOMINATIM_GAP_MS),
      () => Bun.sleep(NOMINATIM_GAP_MS),
    );
    kept.set(id, { at: Date.now(), place });
    place.catch(() => kept.delete(id));
    return place;
  };

  const details = async (ref: PlaceRef, language = "en"): Promise<PlaceDetails> => {
    const p = await lookup(ref);
    const names = p.namedetails ?? {};
    const tags = p.extratags ?? {};
    const short = language.split("-")[0]!;
    const types = typesOf(p.category, p.type);
    const hours = tags.opening_hours;
    return {
      ref: `osm:${TYPE_LETTER[p.osm_type]}${p.osm_id}`,
      // Without a name in that language, the name on the spot is the local one.
      name:
        names[`name:${language}`] ??
        names[`name:${short}`] ??
        (short === "en" ? p.name || names.name : names.name) ??
        p.display_name.split(",")[0]!,
      location: { lat: Number(p.lat), lng: Number(p.lon) },
      types,
      primaryType: types[0] ?? null,
      address: p.display_name.split(", ").slice(1).join(", ") || null,
      googleMapsUri: null,
      openingHours: hours
        ? { weekdayDescriptions: hours.split(/\s*;\s*/).filter(Boolean), periods: [] }
        : null,
      utcOffsetMinutes: null,
      website: tags.website ?? tags["contact:website"] ?? null,
      phone: tags.phone ?? tags["contact:phone"] ?? null,
    };
  };

  const search = (query: string, near?: LatLng, options?: SearchOptions) =>
    photon(query, near, "any", options);
  return {
    owns: (ref) => ref.startsWith("osm:"),
    search,
    async autocomplete(input, _session, near, kind, _source, options) {
      return (await photon(input, near, kind, options)).map((p) => ({
        ref: p.ref,
        mainText: p.name,
        secondaryText: p.address,
        types: p.types,
        location: p.location,
      }));
    },
    details: (ref, options) => details(ref, options?.language),
    basics: (ref, options) => details(ref, options?.language),
    async area(ref, options) {
      const place = await details(ref, options?.language);
      const { address } = await lookup(ref);
      return {
        ref,
        location: place.location,
        countryCode: address?.country_code?.toUpperCase() ?? null,
        name: place.name,
      };
    },
    async coordinates(ref) {
      try {
        return (await details(ref)).location;
      } catch (err) {
        if (err instanceof IntegrationError && err.upstreamStatus === 404) return null;
        throw err;
      }
    },
    resolveLink: (url, options) => resolveLinkWithSearch(url, fetchFn, search, options),
  };
}
