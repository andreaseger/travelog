/**
 * Builds apps/web/src/map/high-speed-rail, the world's high-speed railways on the map, from OpenStreetMap
 * (ODbL) through the public Overpass servers: every track tagged highspeed=yes, without sidings and test
 * tracks, one path for both directions. The map's own tiles don't tell high-speed railways from others.
 * The Android app packs the same files; high-speed-rail-date.json tells how old the lines are.
 *
 *   bun apps/server/scripts/build-high-speed-rail.ts
 *
 * The servers are often busy, so this can take from minutes to an hour. Parts that arrived are kept in
 * .data/high-speed-rail for a day: run it again and it goes on from there. It writes nothing unless every
 * part is whole and no region has lost lines; --accept-losses if those are really gone.
 */
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { PUBLIC_OVERPASS } from "../src/integrations/overpass.ts";
import { mergePaths } from "../src/integrations/transit-lines.ts";

const CACHE = new URL("../../../.data/high-speed-rail", import.meta.url).pathname;
const OUT = new URL("../../web/src/map/high-speed-rail/high-speed-rail.json", import.meta.url).pathname;
const DATE = OUT.replace(/\.json$/, "-date.json");
const DAY_MS = 24 * 60 * 60_000;
/** South, west, north, east: the parts of the world that have any, small because busy servers refuse large ones. */
const PARTS = [
  "27,-12,72,3",
  "27,3,72,10",
  "27,10,72,20",
  "27,20,72,50",
  "0,-30,27,72",
  "0,72,55,105",
  "0,105,28,110",
  "28,105,55,110",
  "0,110,20,150",
  "20,110,28,116",
  "28,110,34,116",
  "34,110,55,116",
  "20,116,30,119",
  "20,119,30,122",
  "30,116,33,122",
  "33,116,37,122",
  "37,116,55,122",
  "20,122,50,132",
  "20,132,50,150",
  "-50,90,0,155",
  "-60,-170,72,-30",
];
/** Pauses after a refusal, twice as long each time; and how long to wait for one part altogether. */
const FIRST_PAUSE_MS = 15_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
const PATIENCE_MS = 45 * 60_000;
/** How far a line may be off its track: less than its own width where it is drawn, up to zoom 12. */
const TOLERANCE_M = 80;
/** Tracks are compared in bands of latitude, where a degree of longitude is about as long everywhere. */
const BAND = 5;
/** Regions of the check are so many degrees wide and high, and may lose this share or a few km (mappers correct things). */
const REGION = 10;
const MAY_LOSE = 0.05;
const MAY_LOSE_KM = 20;

type Way = { type: "way"; id: number; geometry: { lat: number; lon: number }[] };
type Count = { type: "count"; tags: { ways: string } };
type Path = [number, number][];

/** VK's is free for any project too, but only for this: the app's requests tell which cities somebody looks at. */
const SERVERS = ["https://maps.vk.com/osm/tools/overpass/api/interpreter", ...PUBLIC_OVERPASS];
const servers = SERVERS.map((url) => ({ url, failures: 0, pausedUntil: 0 }));

/** The ways of an answer, or why it isn't whole: out of time or memory Overpass still answers 200. */
function waysOf(text: string): Way[] {
  const { elements, remark } = JSON.parse(text) as { elements: (Way | Count)[]; remark?: string };
  if (/error/i.test(remark ?? "")) throw new Error(remark);
  const ways = elements.filter((e) => e.type === "way");
  const count = elements.find((e) => e.type === "count")?.tags.ways;
  if (Number(count) !== ways.length) throw new Error(`${ways.length} tracks came, but it has ${count}`);
  return ways;
}

async function fetchPart(part: string): Promise<string> {
  // The rare tag first: looking through all railways of a region takes a server minutes.
  const query =
    `[out:json][timeout:120][maxsize:${256 * 1024 * 1024}];` +
    `way[highspeed=yes][railway=rail][!service][usage!=test]->.all;` +
    `way.all(${part})->.tracks;.tracks out ids geom;.tracks out count;`;
  const giveUpAt = Date.now() + PATIENCE_MS;
  for (;;) {
    const server = servers.reduce((a, b) => (b.pausedUntil < a.pausedUntil ? b : a));
    if (server.pausedUntil > giveUpAt)
      throw new Error("The Overpass servers are too busy. What arrived is kept: try again later today.");
    await Bun.sleep(Math.max(0, server.pausedUntil - Date.now()));
    try {
      const res = await fetch(server.url, {
        method: "POST",
        headers: { "user-agent": "trip-planner/1.0" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(180_000),
      });
      const text = await res.text();
      if (!res.ok)
        throw new Error(`${res.status}${/too busy|quota/.exec(text)?.[0].replace(/^/, " ") ?? ""}`);
      waysOf(text);
      server.failures = 0;
      return text;
    } catch (err) {
      const pause = Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** server.failures++);
      server.pausedUntil = Date.now() + pause;
      console.log(
        `  ${new URL(server.url).host}: ${(err as Error).message}; left alone for ${pause / 1000} s`,
      );
    }
    if (Date.now() > giveUpAt)
      throw new Error("The Overpass servers are too busy. What arrived is kept: try again later today.");
  }
}

/** Kilometres of line in each region. */
function kmByRegion(paths: readonly Path[]): Map<string, number> {
  const regions = new Map<string, number>();
  for (const path of paths)
    for (let i = 1; i < path.length; i++) {
      const [[lng0, lat0], [lng, lat]] = [path[i - 1]!, path[i]!];
      const km = 111.2 * Math.hypot(lat - lat0, (lng - lng0) * Math.cos((lat * Math.PI) / 180));
      const corner = (n: number) => Math.floor(n / REGION) * REGION;
      const region = `${corner(lat)},${corner(lng)}`;
      regions.set(region, (regions.get(region) ?? 0) + km);
    }
  return regions;
}
const total = (regions: Map<string, number>) => Math.round([...regions.values()].reduce((a, b) => a + b, 0));

const shipped = ((await Bun.file(OUT).json()) as { coordinates: Path[] }).coordinates;
const { fetched } = (await Bun.file(DATE).json()) as { fetched: string };
const days = Math.floor((Date.now() - Date.parse(fetched)) / DAY_MS);
console.log(`The lines we ship are from ${fetched}, ${days} days ago.`);

mkdirSync(CACHE, { recursive: true });
const ways = new Map<number, Way>();
let oldest = Date.now();
for (const [i, part] of PARTS.entries()) {
  const file = join(CACHE, `part ${part}.json`);
  const kept = existsSync(file) && Date.now() - statSync(file).mtimeMs < DAY_MS;
  if (!kept) {
    await Bun.write(file, await fetchPart(part));
    // One request at a time, with a pause: the servers are everybody's.
    await Bun.sleep(5000);
  }
  oldest = Math.min(oldest, statSync(file).mtimeMs);
  const found = waysOf(await Bun.file(file).text());
  // A way across a border of two parts is in both.
  for (const way of found) ways.set(way.id, way);
  console.log(`${i + 1} of ${PARTS.length}: ${found.length} tracks${kept ? " (from the last run)" : ""}`);
}

const paths: Path[] = [];
for (let south = -60; south < 75; south += BAND) {
  const north = south + BAND;
  const members = [...ways.values()]
    .filter(({ geometry }) => geometry.some(({ lat }) => lat >= south && lat <= north))
    .map(({ geometry }) => ({ type: "way", geometry }));
  if (members.length)
    paths.push(...mergePaths([{ members }], { south, north, west: -180, east: 180 }, TOLERANCE_M));
}
const round = (n: number) => Math.round(n * 1e4) / 1e4;
const coordinates = paths.map((path) => path.map(([lng, lat]): [number, number] => [round(lng), round(lat)]));

const [before, after] = [kmByRegion(shipped), kmByRegion(coordinates)];
const losses = [...before].filter(([region, km]) => {
  const lost = km - (after.get(region) ?? 0);
  return lost > MAY_LOSE_KM && lost > km * MAY_LOSE;
});
for (const [region, km] of losses)
  console.log(`Lost lines from ${region}: ${Math.round(km)} km → ${Math.round(after.get(region) ?? 0)} km`);
if (losses.length && !process.argv.includes("--accept-losses"))
  throw new Error(
    "Nothing written: lines are missing. Look there on openstreetmap.org; --accept-losses if right.",
  );

const json = JSON.stringify({ type: "MultiLineString", coordinates });
await Bun.write(OUT, `${json}\n`);
await Bun.write(DATE, `{ "fetched": "${new Date(oldest).toISOString().slice(0, 10)}" }\n`);
rmSync(CACHE, { recursive: true });
console.log(
  `${ways.size} tracks → ${paths.length} paths, ${total(before)} km → ${total(after)} km, ` +
    `${Math.round(json.length / 1024)} KB (${Math.round(Bun.gzipSync(json).length / 1024)} KB zipped)`,
);
