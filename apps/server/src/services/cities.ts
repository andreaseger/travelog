// City suggestions for naming a Destination or Home, from the GeoNames list built by
// scripts/build-cities.ts (cities with 15,000+ people). Search runs in memory: no network.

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
};

/** The shape of data/cities.json; `cities` rows follow `columns`. */
type CityFile = {
  languages: Record<string, string>;
  zones: string[];
  regions: string[];
  cities: [string, string, string, number, number, number, number, number][];
};

/**
 * Text for matching: decomposed, without accents and case, punctuation and spaces as one space.
 * "Zürich" and "zurich" fold alike; so do "Xi'an" and "xi an". Scripts without case (大阪) only
 * lose their combining marks.
 */
export function fold(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[ßøłđæœı]/g, (c) => FOLD_LETTERS[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
// Letters NFKD leaves whole.
const FOLD_LETTERS: Record<string, string> = { ß: "ss", ø: "o", ł: "l", đ: "d", æ: "ae", œ: "oe", ı: "i" };

type Entry = { city: City; name: string; local: string | null };

export type CityIndex = { search: (query: string, limit?: number) => City[] };

/**
 * Prefix search over the English and local names. Biggest cities first, except that a city named
 * exactly what was typed always makes the list (Bath, even when bigger "Bath…" towns exist).
 */
export function cityIndex(cities: City[]): CityIndex {
  const entries: Entry[] = cities
    .toSorted((a, b) => b.population - a.population)
    .map((city) => ({ city, name: fold(city.name), local: city.localName ? fold(city.localName) : null }));
  return {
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
  };
}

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

const loaded = new Map<string, Promise<CityIndex>>();

/** The index for the file at `path`, read on first use and kept for the life of the process. */
export function loadCities(path: string): Promise<CityIndex> {
  let index = loaded.get(path);
  if (!index) {
    index = Bun.file(path)
      .json()
      .then((file: CityFile) => cityIndex(parseCities(file)));
    // A failed read is retried on the next search instead of being kept.
    index.catch(() => loaded.delete(path));
    loaded.set(path, index);
  }
  return index;
}
