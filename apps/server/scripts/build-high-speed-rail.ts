/**
 * Builds apps/web/src/map/high-speed-rail/high-speed-rail.json, the world's high-speed railways on the
 * map, from OpenStreetMap (ODbL) through the public Overpass API: every track tagged highspeed=yes,
 * without sidings and test tracks, one path for both directions. The map's own tiles don't tell
 * high-speed railways from others. The Android app packs the same file.
 *
 * Downloads land in .data/high-speed-rail (about 180 MB, kept between runs; pass --fresh to fetch
 * again). New lines open a few times a year, so run it now and then:
 *
 *   bun apps/server/scripts/build-high-speed-rail.ts
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PUBLIC_OVERPASS } from "../src/integrations/overpass.ts";
import { mergePaths } from "../src/integrations/transit-lines.ts";

const CACHE = new URL("../../../.data/high-speed-rail", import.meta.url).pathname;
const OUT = new URL("../../web/src/map/high-speed-rail/high-speed-rail.json", import.meta.url).pathname;
/** South, west, north, east: the parts of the world that have any, each an answer of 35 MB at most. */
const PARTS = [
  "27,-12,72,3",
  "27,3,72,10",
  "27,10,72,20",
  "27,20,72,50",
  "0,-30,27,34",
  "0,34,27,72",
  "0,72,55,110",
  "0,110,20,150",
  "20,110,55,116",
  "20,116,55,122",
  "20,122,50,150",
  "-50,90,0,155",
  "-60,-170,72,-30",
];
/** How far a line may be off its track: less than its own width where it is drawn, up to zoom 12. */
const TOLERANCE_M = 80;
/** Tracks are compared in bands of latitude, where a degree of longitude is about as long everywhere. */
const BAND = 5;

type Way = { id: number; geometry: { lat: number; lon: number }[] };

if (process.argv.includes("--fresh")) rmSync(CACHE, { recursive: true, force: true });
mkdirSync(CACHE, { recursive: true });

const ways = new Map<number, Way>();
for (const part of PARTS) {
  const file = join(CACHE, `${part}.json`);
  if (!existsSync(file)) {
    const query = `[out:json][timeout:160][bbox:${part}];way[railway=rail][highspeed=yes][!service][usage!=test];out geom;`;
    const res = await fetch(PUBLIC_OVERPASS, {
      method: "POST",
      headers: { "user-agent": "trip-planner/1.0" },
      body: new URLSearchParams({ data: query }),
    });
    const answer = await res.text();
    // Out of time or memory it still answers 200, with a part of the lines.
    if (!res.ok || /"remark":\s*"[^"]*error/i.test(answer))
      throw new Error(`Overpass, ${part}: ${res.status} ${answer.slice(0, 300)}`);
    await Bun.write(file, answer);
    // One request at a time, with a pause: the server is everybody's.
    await Bun.sleep(2000);
  }
  // A way across a border of two parts is in both.
  for (const way of ((await Bun.file(file).json()) as { elements: Way[] }).elements) ways.set(way.id, way);
}

const paths: [number, number][][] = [];
for (let south = -60; south < 75; south += BAND) {
  const north = south + BAND;
  const members = [...ways.values()]
    .filter(({ geometry }) => geometry.some(({ lat }) => lat >= south && lat <= north))
    .map(({ geometry }) => ({ type: "way", geometry }));
  if (members.length)
    paths.push(...mergePaths([{ members }], { south, north, west: -180, east: 180 }, TOLERANCE_M));
}
const round = (n: number) => Math.round(n * 1e4) / 1e4;
const coordinates = paths.map((path) => path.map(([lng, lat]) => [round(lng), round(lat)]));
const json = JSON.stringify({ type: "MultiLineString", coordinates });
await Bun.write(OUT, `${json}\n`);
console.log(
  `${ways.size} tracks → ${paths.length} paths, ${coordinates.flat().length} points, ${Math.round(json.length / 1024)} KB (${Math.round(Bun.gzipSync(json).length / 1024)} KB zipped)`,
);
