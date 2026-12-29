/**
 * Builds apps/web/src/map/high-speed-rail, the world's high-speed railways on the map, from OpenStreetMap
 * (ODbL) through the public Overpass servers: every track tagged highspeed=yes, without sidings and test
 * tracks, one path for both directions. The map's own tiles don't tell high-speed railways from others.
 * The Android app packs the same files; high-speed-rail-date.json tells how old the lines are.
 *
 *   bun apps/server/scripts/build-high-speed-rail.ts
 *
 * It asks for the list of all such tracks first and then for those, some thousand at a time. The servers
 * are often busy, so this can take from minutes to an hour. What arrived is kept in .data/high-speed-rail
 * for a day: run it again and it goes on from there. It writes nothing unless all tracks came and no region
 * has lost lines; --accept-losses if those are really gone.
 */
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { PUBLIC_OVERPASS } from "../src/integrations/overpass.ts";
import { mergePaths } from "../src/integrations/transit-lines.ts";

const CACHE = new URL("../../../.data/high-speed-rail", import.meta.url).pathname;
const OUT = new URL("../../web/src/map/high-speed-rail/high-speed-rail.json", import.meta.url).pathname;
const DATE = OUT.replace(/\.json$/, "-date.json");
const DAY_MS = 24 * 60 * 60_000;
/** Few enough for a busy server to take the request. */
const TRACKS_AT_ONCE = 6000;
/** So many of the list may be gone when they are asked for: somebody is always editing the map. */
const MAY_BE_GONE = 5;
/** Pauses after a refusal, twice as long each time; and how long to wait for one answer altogether. */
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
type Path = [number, number][];

/** VK's is free for any project too, but only for this: the app's requests tell which cities somebody looks at. */
const SERVERS = ["https://maps.vk.com/osm/tools/overpass/api/interpreter", ...PUBLIC_OVERPASS];
const servers = SERVERS.map((url) => ({ url, failures: 0, pausedUntil: 0 }));

/** What an answer holds, or why it isn't whole: out of time or memory Overpass still answers 200. */
function waysOf(text: string, wanted: number): Way[] {
  const { elements, remark } = JSON.parse(text) as { elements: Way[]; remark?: string };
  if (/error/i.test(remark ?? "")) throw new Error(remark);
  if (elements.length < wanted) throw new Error(`only ${elements.length} of ${wanted} tracks came`);
  return elements;
}

async function ask(query: string, wanted: number): Promise<string> {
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
        body: new URLSearchParams({
          data: `[out:json][timeout:60][maxsize:${256 * 1024 * 1024}];${query}`,
        }),
        signal: AbortSignal.timeout(120_000),
      });
      const text = await res.text();
      if (!res.ok)
        throw new Error(`${res.status}${/too busy|quota/.exec(text)?.[0].replace(/^/, " ") ?? ""}`);
      waysOf(text, wanted);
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

/** The ways that answer a query: from the last run when that was today, else from a server. */
async function waysFor(name: string, query: string, wanted: number): Promise<Way[]> {
  const file = join(CACHE, name);
  if (!existsSync(file) || Date.now() - statSync(file).mtimeMs > DAY_MS) {
    await Bun.write(`${file}.new`, await ask(query, wanted));
    renameSync(`${file}.new`, file);
    // One request at a time, with a pause: the servers are everybody's.
    await Bun.sleep(5000);
  }
  return waysOf(await Bun.file(file).text(), wanted);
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
const list = "way[highspeed=yes][railway=rail][!service][usage!=test];out ids;";
const ids = (await waysFor("list.json", list, 1)).map((way) => way.id).sort((a, b) => a - b);
const fetchedAt = statSync(join(CACHE, "list.json")).mtime;
const ways: Way[] = [];
for (let i = 0; i < ids.length; i += TRACKS_AT_ONCE) {
  const some = ids.slice(i, i + TRACKS_AT_ONCE);
  // Named after what is in it: another list, other files.
  const name = `${Bun.hash(some.join()).toString(36)}.json`;
  ways.push(...(await waysFor(name, `way(id:${some.join()});out ids geom;`, some.length - MAY_BE_GONE)));
  console.log(`${ways.length} of ${ids.length} tracks`);
}

const paths: Path[] = [];
for (let south = -60; south < 75; south += BAND) {
  const north = south + BAND;
  const members = ways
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
await Bun.write(DATE, `{ "fetched": "${fetchedAt.toISOString().slice(0, 10)}" }\n`);
rmSync(CACHE, { recursive: true });
console.log(
  `${ways.length} tracks → ${paths.length} paths, ${total(before)} km → ${total(after)} km, ` +
    `${Math.round(json.length / 1024)} KB (${Math.round(Bun.gzipSync(json).length / 1024)} KB zipped)`,
);
