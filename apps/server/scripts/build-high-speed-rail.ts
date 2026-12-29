/**
 * Builds apps/web/src/map/high-speed-rail/high-speed-rail.json, the world's high-speed railways the web
 * and the Android app come with, from OpenStreetMap (ODbL) through the public Overpass API, and the date
 * they are from beside it. It does the same as the button in Settings, which updates one server and the
 * apps that use it, so this is only for what a new server starts with. Takes about a minute:
 *
 *   bun apps/server/scripts/build-high-speed-rail.ts
 */
import { createOverpass } from "../src/integrations/overpass.ts";

const OUT = new URL("../../web/src/map/high-speed-rail/", import.meta.url).pathname;

const coordinates = await createOverpass("trip-planner/1.0").highSpeedRail();
const json = JSON.stringify({ type: "MultiLineString", coordinates });
await Bun.write(`${OUT}high-speed-rail.json`, `${json}\n`);
const fetchedAt = new Date().toISOString();
await Bun.write(`${OUT}high-speed-rail-date.json`, `${JSON.stringify({ fetchedAt })}\n`);
console.log(
  `${coordinates.length} paths, ${coordinates.flat().length} points, ${Math.round(json.length / 1024)} KB (${Math.round(Bun.gzipSync(json).length / 1024)} KB zipped)`,
);
