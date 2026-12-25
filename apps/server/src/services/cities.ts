import { readFileSync } from "node:fs";
import { distanceMeters, fold } from "@travelog/domain/rules";
import { timeZoneAt } from "../integrations/timezone.ts";
import { IntegrationError, type PlaceProvider, type SearchOptions } from "../integrations/types.ts";

// City suggestions for naming a Destination or Home, from the GeoNames list built by
// scripts/build-cities.ts (cities with 15,000+ people). Search runs in memory: no network. When
// that list has no good match and a place provider is configured, it suggests places too
// (Pingyao, Hallstatt): see searchCities.

/** A city as the API returns it: everything a new Destination needs. */
export type City = {
  name: string;
  /** Name in the country's main language and script, e.g. 大阪; null when it matches `name`. */
  localName: string | null;
  /** BCP 47 tag of `localName`, e.g. "ja", "zh-Hans"; null without a local name. */
  lang: string | null;
  countryCode: string;
  /** English country name, e.g. "Japan". */
  country: string;
  /** State or province, to tell Portland, Oregon from Portland, Maine. */
  region: string | null;
  lat: number;
  lng: number;
  timeZone: string;
  population: number;
  /** The provider's place ref ("osm:…", "google:…") for a city picked from its suggestions. */
  placeRef?: string;
};

/** The shape of data/cities.json; `cities` rows follow `columns`. */
type CityFile = {
  languages: Record<string, string>;
  zones: string[];
  regions: string[];
  cities: [string, string, string, number, number, number, number, number][];
};

type Entry = { city: City; name: string; local: string | null };

export type CityIndex = {
  search: (query: string, limit?: number) => City[];
  /** The city a place goes by: the closest one, where a big one counts from farther away. */
  near: (lat: number, lng: number) => City | null;
  /** BCP 47 tag of a country's local names, e.g. "ja" for JP; null without one main language. */
  languageOf: (countryCode: string) => string | null;
};

/**
 * Prefix search over the English and local names. Biggest cities first, except that a city named
 * exactly what was typed always makes the list (Bath, even when bigger "Bath…" towns exist).
 */
export function cityIndex(cities: City[], languages: Record<string, string> = {}): CityIndex {
  const entries: Entry[] = cities
    .toSorted((a, b) => b.population - a.population)
    .map((city) => ({ city, name: fold(city.name), local: city.localName ? fold(city.localName) : null }));
  // One degree squares, so that naming a place looks at a few dozen cities instead of all of them.
  const squares = new Map<string, City[]>();
  const square = (lat: number, lng: number) => `${lat},${((lng + 540) % 360) - 180}`;
  for (const { city } of entries) {
    const key = square(Math.floor(city.lat), Math.floor(city.lng));
    const there = squares.get(key);
    if (there) there.push(city);
    else squares.set(key, [city]);
  }
  return {
    near(lat, lng) {
      let best: { city: City; score: number } | null = null;
      const wide = Math.ceil(NEAR_KM / 111 / Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
      for (let y = Math.floor(lat) - 1; y <= Math.floor(lat) + 1; y++) {
        for (let x = Math.floor(lng) - wide; x <= Math.floor(lng) + wide; x++) {
          for (const city of squares.get(square(y, x)) ?? []) {
            const km = distanceMeters({ lat, lng }, city) / 1000;
            const score = (km + CENTRE_KM) / Math.cbrt(city.population);
            if (km <= NEAR_KM && (!best || score < best.score)) best = { city, score };
          }
        }
      }
      return best?.city ?? null;
    },
    search(query, limit = 10) {
      const q = fold(query);
      if (!q) return [];
      const found: Entry[] = [];
      let exact = 0;
      for (const entry of entries) {
        const isExact = entry.name === q || entry.local === q;
        if (!isExact && (found.length >= limit || !(entry.name.startsWith(q) || entry.local?.startsWith(q))))
          continue;
        if (isExact) exact++;
        found.push(entry);
        // Past the limit only exact matches are added; drop the smallest prefix match for each.
        if (found.length > limit) {
          const last = found.findLastIndex((e) => e.name !== q && e.local !== q);
          found.splice(last, 1);
        }
        if (exact >= limit) break;
      }
      return found.map((e) => e.city);
    },
    languageOf: (cc) => languages[cc] ?? null,
  };
}

/** A place this far from every listed city is on its own. */
const NEAR_KM = 30;
/** Added to every distance, so standing in the middle of a ward or suburb still means the big city. */
const CENTRE_KM = 3;

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

/** Turns the compact file into cities. */
export function parseCities(file: CityFile): City[] {
  return file.cities.map(([name, local, cc, region, lat, lng, population, zone]) => ({
    name,
    localName: local || null,
    lang: local ? (file.languages[cc] ?? null) : null,
    countryCode: cc,
    country: countryNames.of(cc) ?? cc,
    region: file.regions[region] ?? null,
    lat,
    lng,
    timeZone: file.zones[zone]!,
    population,
  }));
}

const loaded = new Map<string, CityIndex>();

/** The index for the file at `path`, read on first use and kept for the life of the process. */
export function loadCities(path: string): CityIndex {
  let index = loaded.get(path);
  if (!index) {
    const file = JSON.parse(readFileSync(path, "utf8")) as CityFile;
    index = cityIndex(parseCities(file), file.languages);
    loaded.set(path, index);
  }
  return index;
}

// The place search's suggestions. It is shared or has a small daily quota, so it is asked only when the bundled list has no good match.

/** The place search is asked from this many letters on. */
export const PLACE_MIN_LENGTH = 3;

/** A suggestion from the place search: picking it costs one lookup (GET /places/cities/:ref). */
export type PlaceCity = {
  ref: string;
  name: string;
  /** Where it is, e.g. "Jinzhong, Shanxi, China". */
  place: string | null;
  /** Guessed from the last part of `place`; it decides the language of the local name. */
  countryCode: string | null;
};

export type CitySearch = {
  cities: City[];
  /** The place search's suggestions, after the bundled cities; empty when it wasn't asked. */
  places: PlaceCity[];
  /** Why those suggestions are missing when they should be there, e.g. a quota error. */
  note: string | null;
};

/**
 * Does the bundled list miss what was typed? Not when a city is named exactly that, nor when there
 * are a few cities whose English name starts with it.
 */
export function needsMoreCities(query: string, cities: City[]) {
  const q = fold(query);
  if (q.length < PLACE_MIN_LENGTH) return false;
  if (cities.some((c) => fold(c.name) === q || (c.localName && fold(c.localName) === q))) return false;
  return cities.length < 3 || !cities.some((c) => fold(c.name).startsWith(q));
}

/**
 * Bundled cities whose name starts with `query`, then the place search's when the list misses it.
 * It is only asked with a `session` (the client's Autocomplete session token), and its errors
 * only add a note: the bundled cities always come back.
 */
export async function searchCities(
  index: CityIndex,
  places: PlaceProvider | null,
  query: string,
  session?: string,
  options?: SearchOptions,
): Promise<CitySearch> {
  const cities = index.search(query, 10);
  if (!places || !session || !needsMoreCities(query, cities)) return { cities, places: [], note: null };
  try {
    const found = await places.autocomplete(query, session, undefined, "area", "auto", options);
    return {
      cities,
      places: found.map((s) => ({
        ref: s.ref,
        name: s.mainText,
        place: s.secondaryText,
        countryCode: countryCodeOf(s.secondaryText?.split(",").at(-1) ?? ""),
      })),
      note: null,
    };
  } catch (err) {
    console.error(`City suggestions for "${query}": ${(err as Error).message}`);
    const quota = err instanceof IntegrationError && err.upstreamStatus === 429;
    return {
      cities,
      places: [],
      note: quota
        ? "The search's daily limit is used up: cities from the list only"
        : "The search didn't answer: cities from the list only",
    };
  }
}

/**
 * A city from one of those suggestions, with everything a new Destination needs: one Place
 * Details Essentials lookup (coordinates, country and address) in the country's language, which
 * gives the local name too. The time zone comes from the coordinates. Ends the Autocomplete session.
 */
export async function cityFromPlace(
  index: CityIndex,
  places: PlaceProvider,
  ref: string,
  options: { name: string; countryCode?: string; session?: string },
): Promise<City> {
  const guessed = options.countryCode?.toUpperCase();
  const lang = guessed ? index.languageOf(guessed) : null;
  const area = await places.area(ref, {
    session: options.session,
    language: lang ? googleLanguage(lang, guessed!) : "en",
  });
  if (!area.location) throw new IntegrationError("No location is known for this place");
  const { lat, lng } = area.location;
  const timeZone = timeZoneAt(lat, lng);
  if (!timeZone) throw new IntegrationError("No time zone found for this place");
  const cc = area.countryCode?.toUpperCase() ?? "";
  // The name came in the guessed country's language; it only counts if the guess was right.
  const local =
    lang && cc === guessed && area.name && fold(area.name) !== fold(options.name) ? area.name : null;
  return {
    name: options.name,
    localName: local,
    lang: local ? lang : null,
    countryCode: cc,
    country: cc ? (countryNames.of(cc) ?? cc) : "",
    region: null,
    lat,
    lng,
    timeZone,
    population: 0,
    placeRef: area.ref,
  };
}

/** Google's code for a local-name language: it knows Chinese by region and Norwegian as "no". */
function googleLanguage(tag: string, countryCode: string) {
  if (tag === "zh-Hans") return "zh-CN";
  if (tag === "zh-Hant") return countryCode === "HK" || countryCode === "MO" ? "zh-HK" : "zh-TW";
  if (tag === "nb") return "no";
  return tag;
}

let countryCodes: Map<string, string> | undefined;

/** "China" → "CN", from the English country names that Intl knows (and Google's USA and UK). */
export function countryCodeOf(name: string): string | null {
  if (!countryCodes) {
    countryCodes = new Map([
      ["usa", "US"],
      ["uk", "GB"],
    ]);
    const A = "A".charCodeAt(0);
    for (let i = 0; i < 26 * 26; i++) {
      const code = String.fromCharCode(A + Math.floor(i / 26), A + (i % 26));
      const english = countryNames.of(code);
      if (english && english !== code) countryCodes.set(english.toLowerCase(), code);
    }
  }
  return countryCodes.get(name.trim().toLowerCase()) ?? null;
}
