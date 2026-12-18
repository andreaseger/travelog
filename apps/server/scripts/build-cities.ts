/**
 * Builds apps/server/data/cities.json, the city list behind GET /api/places/cities, from GeoNames
 * (https://www.geonames.org, CC BY 4.0):
 *
 * - cities15000.zip: every place with 15,000+ people (and every capital): name, coordinates,
 *   country, admin1 code, population, IANA time zone.
 * - admin1CodesASCII.txt: the English names of states and provinces, to tell Portland, Oregon from
 *   Portland, Maine.
 * - alternateNamesV2.zip: names with a language tag, for the English name and the local name.
 *
 * Downloads land in .data/geonames (kept between runs; pass --fresh to fetch again). Needs `unzip`.
 *
 *   bun apps/server/scripts/build-cities.ts
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../../..", import.meta.url).pathname;
const CACHE = join(ROOT, ".data/geonames");
const OUT = new URL("../data/cities.json", import.meta.url).pathname;
const BASE = "https://download.geonames.org/export/dump/";

/**
 * The language of a country's local names: the BCP 47 tag stored on the Destination, and the
 * GeoNames language codes to take the name from, best first. Countries without one main language
 * (India, Switzerland, Belgium…) are left out, so their cities get no local name.
 */
const LANGUAGES: Record<string, { tag: string; from: string[] }> = {};
const add = (countries: string, tag: string, from: string[] = [tag]) => {
  for (const cc of countries.split(" ")) LANGUAGES[cc] = { tag, from };
};
add("JP", "ja");
add("KR KP", "ko");
add("CN", "zh-Hans", ["zh-CN", "zh-Hans", "zh"]);
add("TW", "zh-Hant", ["zh-TW", "zh-Hant", "zh"]);
add("HK MO", "zh-Hant", ["zh-HK", "zh-Hant", "zh-TW", "zh"]);
add("TH", "th");
add("LA", "lo");
add("KH", "km");
add("MM", "my");
add("VN", "vi");
add("MN", "mn");
add("RU", "ru");
add("UA", "uk");
add("BY", "be");
add("KZ", "kk");
add("KG", "ky");
add("TJ", "tg");
add("BG", "bg");
add("RS", "sr");
add("MK", "mk");
add("GR CY", "el");
add("GE", "ka");
add("AM", "hy");
add("IL", "he");
add("IR AF", "fa");
add("PK", "ur");
add("BD", "bn");
add("NP", "ne");
add("LK", "si");
add("ET", "am");
add("AE SA QA KW BH OM YE JO LB SY IQ PS EG LY TN DZ MA SD", "ar");
add("TR", "tr");
add("DE AT LI", "de");
add("FR MC", "fr");
add("IT SM", "it");
add("ES MX AR CO PE VE CL EC GT CU BO DO HN PY SV NI CR PA UY", "es");
add("PT BR", "pt");
add("NL", "nl");
add("PL", "pl");
add("CZ", "cs");
add("SK", "sk");
add("HU", "hu");
add("RO MD", "ro");
add("HR", "hr");
add("SI", "sl");
add("AL", "sq");
add("DK", "da");
add("SE", "sv");
add("NO", "nb", ["nb", "no"]);
add("FI", "fi");
add("EE", "et");
add("LV", "lv");
add("LT", "lt");
add("IS", "is");
add("ID", "id");

/** Languages written in Latin script: their local name is kept only when it differs from the English one. */
const LATIN_LANGUAGES = new Set(
  "vi tr de fr it es pt nl pl cs sk hu ro hr sl sq da sv nb fi et lv lt is id".split(" "),
);
const LATIN = /^[\p{Script=Latin}\p{M}\p{N}\p{P}\p{Zs}]+$/u;

/** Populated places that are not towns of their own: parts of a city, abandoned or historic places. */
const SKIP_FEATURES = new Set(["PPLX", "PPLH", "PPLQ", "PPLW", "PPLCH"]);

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

async function download(file: string, fresh: boolean) {
  const path = join(CACHE, file);
  if (existsSync(path) && !fresh) return path;
  console.log(`Downloading ${BASE}${file}`);
  const res = await fetch(BASE + file);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  await Bun.write(path, res);
  return path;
}

/** The lines of one file inside a zip, streamed (alternateNamesV2.txt is close to 800 MB). */
async function* zippedLines(zip: string, file: string) {
  const proc = Bun.spawn(["unzip", "-p", zip, file], { stdout: "pipe", stderr: "inherit" });
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of proc.stdout) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    yield* lines;
  }
  if (rest) yield rest;
  if ((await proc.exited) !== 0) throw new Error(`unzip ${zip} ${file} failed`);
}

type Name = { lang: string; name: string; preferred: boolean; short: boolean };
type City = {
  id: string;
  name: string;
  cc: string;
  admin1: string;
  lat: number;
  lng: number;
  population: number;
  zone: string;
  names: Name[];
};

/** Chinese, Japanese and Korean: the shortest name drops the suffix for "city" (大阪 over 大阪市). */
const CJK = /^(ja|ko|zh)/;
const marks = (s: string) => s.match(/\p{M}/gu)?.length ?? 0;

/**
 * The local name in the country's language. Of the names in the first GeoNames language that has
 * any, history and slang are dropped, and so are Latin spellings of a non-Latin language
 * ("Ōsaka-shi"). In Chinese, Japanese and Korean the shortest wins, which drops the administrative
 * suffix (大阪 over 大阪市, 부산 over 부산광역시). Elsewhere the shortest is often a nickname or an
 * old name (Петербург, שלם), so the preferred name wins, then the short one (กรุงเทพฯ), then the
 * one without vowel marks.
 */
function localName(city: City, english: string) {
  const language = LANGUAGES[city.cc];
  if (!language) return null;
  const latin = LATIN_LANGUAGES.has(language.tag);
  for (const code of language.from) {
    const names = city.names.filter(
      (n) => n.lang === code && n.name.length >= 2 && (latin || !LATIN.test(n.name)),
    );
    if (names.length === 0) continue;
    const best = names.toSorted((a, b) =>
      CJK.test(code)
        ? a.name.length - b.name.length
        : Number(b.preferred) - Number(a.preferred) ||
          Number(b.short) - Number(a.short) ||
          marks(a.name) - marks(b.name),
    )[0]!;
    return fold(best.name) === fold(english) ? null : { name: best.name, lang: language.tag };
  }
  return null;
}

/**
 * GeoNames' main name is usually English already; a preferred English name wins over it. Japanese
 * and Korean names lose a romanised "city" suffix (Nara-shi, Goyang-si).
 */
function englishName(city: City) {
  const en = city.names.find((n) => n.lang === "en" && n.preferred);
  const name = en && LATIN.test(en.name) ? en.name : city.name;
  return city.cc === "JP" || city.cc === "KR" ? name.replace(/-(shi|si)$/, "") : name;
}

async function main() {
  const fresh = process.argv.includes("--fresh");
  if (fresh) rmSync(CACHE, { recursive: true, force: true });
  mkdirSync(CACHE, { recursive: true });
  const citiesZip = await download("cities15000.zip", fresh);
  const admin1File = await download("admin1CodesASCII.txt", fresh);
  const namesZip = await download("alternateNamesV2.zip", fresh);

  const cities = new Map<string, City>();
  for await (const line of zippedLines(citiesZip, "cities15000.txt")) {
    const f = line.split("\t");
    if (f.length < 19 || SKIP_FEATURES.has(f[7]!)) continue;
    const zone = f[17]!;
    if (!zone) continue;
    cities.set(f[0]!, {
      id: f[0]!,
      name: f[1]!,
      lat: Number(f[4]),
      lng: Number(f[5]),
      cc: f[8]!,
      admin1: f[10]!,
      population: Number(f[14]) || 0,
      zone,
      names: [],
    });
  }

  const admin1 = new Map<string, string>();
  for (const line of (await Bun.file(admin1File).text()).split("\n")) {
    const [code, name] = line.split("\t");
    if (code && name) admin1.set(code, name);
  }

  const wanted = new Set(["en", ...Object.values(LANGUAGES).flatMap((l) => l.from)]);
  for await (const line of zippedLines(namesZip, "alternateNamesV2.txt")) {
    const tab = line.indexOf("\t");
    const tab2 = line.indexOf("\t", tab + 1);
    const city = cities.get(line.slice(tab + 1, tab2));
    if (!city) continue;
    const f = line.split("\t");
    // 2 language, 3 name, 4 preferred, 5 short, 6 colloquial, 7 historic, 8 from, 9 to.
    if (!wanted.has(f[2]!) || f[6] === "1" || f[7] === "1" || f[9]) continue;
    city.names.push({ lang: f[2]!, name: f[3]!.trim(), preferred: f[4] === "1", short: f[5] === "1" });
  }

  const zones: string[] = [];
  const regions: string[] = [];
  const index = (list: string[], seen: Map<string, number>, value: string) => {
    let i = seen.get(value);
    if (i === undefined) {
      i = list.push(value) - 1;
      seen.set(value, i);
    }
    return i;
  };
  const zoneIds = new Map<string, number>();
  const regionIds = new Map<string, number>();
  const rows = [...cities.values()]
    .toSorted((a, b) => b.population - a.population)
    .map((city) => {
      const name = englishName(city);
      const local = localName(city, name);
      const region = admin1.get(`${city.cc}.${city.admin1}`);
      return [
        name,
        local?.name ?? "",
        city.cc,
        region ? index(regions, regionIds, region) : -1,
        Math.round(city.lat * 1e4) / 1e4,
        Math.round(city.lng * 1e4) / 1e4,
        city.population,
        index(zones, zoneIds, city.zone),
      ];
    });

  const languages = Object.fromEntries(Object.entries(LANGUAGES).map(([cc, l]) => [cc, l.tag]));
  const data = {
    source: "GeoNames (https://www.geonames.org), CC BY 4.0",
    built: new Date().toISOString().slice(0, 10),
    columns: ["name", "localName", "countryCode", "region", "lat", "lng", "population", "timeZone"],
    languages,
    zones,
    regions,
    // One city per line keeps diffs readable when the data is rebuilt.
    cities: rows,
  };
  const json = JSON.stringify({ ...data, cities: [] })
    .replace('"cities":[]', `"cities":[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]`)
    .concat("\n");
  await Bun.write(OUT, json);
  console.log(`${rows.length} cities, ${(json.length / 1e6).toFixed(2)} MB → ${OUT}`);
}

await main();
