// Writes the outline of mainland China that rules/china.ts and the Android app read:
//   bun packages/domain/scripts/china-outline.ts
// The borders are OpenStreetMap's (© OpenStreetMap contributors, ODbL), with the sea around the
// coast, simplified: about 100 m beside a listed city, 4 km in empty country, 50 m around Hong Kong
// and Macau. Only needed again if a border moves.
import { writeFileSync } from "node:fs";
import cities from "../../../apps/server/data/cities.json" with { type: "json" };

type Point = [lng: number, lat: number];
const outputs = [
  "../src/rules/china-outline.json",
  "../../../apps/android/app/src/main/resources/china-outline.json",
];

const span = (ring: Point[], axis: 0 | 1) =>
  ring.reduce(([min, max], at) => [Math.min(min, at[axis]), Math.max(max, at[axis])], [180, -180]);

/** A boundary relation's rings, widest first. */
async function ringsOf(relation: number): Promise<Point[][]> {
  const res = await fetch(`https://polygons.openstreetmap.fr/get_geojson.py?id=${relation}&params=0`);
  if (!res.ok) throw new Error(`Relation ${relation}: ${res.status}`);
  const { coordinates } = (await res.json()) as { coordinates: Point[][][] };
  const width = (ring: Point[]) => span(ring, 0)[1]! - span(ring, 0)[0]!;
  return coordinates.map((polygon) => polygon[0]!).sort((a, b) => width(b) - width(a));
}

/** Kinmen, Matsu and the like: the holes in the sea off Fujian, which come as rings too. */
const isOffFujian = (ring: Point[]) =>
  span(ring, 0)[0]! > 117.5 && span(ring, 0)[1]! < 121 && span(ring, 1)[0]! > 24 && span(ring, 1)[1]! < 27;

const cell = (lng: number, lat: number) => `${Math.floor(lng * 4)},${Math.floor(lat * 4)}`;
const towns = new Map<string, Point[]>();
const [latAt, lngAt] = [cities.columns.indexOf("lat"), cities.columns.indexOf("lng")];
for (const row of cities.cities as unknown[][]) {
  const at: Point = [Number(row[lngAt]), Number(row[latAt])];
  towns.set(cell(...at), [...(towns.get(cell(...at)) ?? []), at]);
}
/** Finer the closer a listed city is. */
function tolerance([lng, lat]: Point) {
  const narrow = Math.cos((lat * Math.PI) / 180);
  let nearest = Infinity;
  for (const x of [-0.25, 0, 0.25])
    for (const y of [-0.25, 0, 0.25])
      for (const town of towns.get(cell(lng + x, lat + y)) ?? [])
        nearest = Math.min(nearest, Math.hypot((town[0] - lng) * narrow, town[1] - lat) * 111);
  return nearest < 6 ? 0.001 : nearest < 15 ? 0.004 : 0.04;
}

/** Douglas-Peucker with a tolerance (in degrees of latitude) for each point. */
function simplify(ring: Point[], tolerance: (at: Point) => number): Point[] {
  const allowed = ring.map(tolerance);
  const half = ring.length >> 1;
  const kept = new Set([0, half]);
  const spans: [number, number][] = [
    [0, half],
    [half, ring.length - 1],
  ];
  for (let span; (span = spans.pop());) {
    const [from, to] = span;
    const [a, b] = [ring[from]!, ring[to]!];
    const narrow = Math.cos((a[1] * Math.PI) / 180);
    const [dx, dy] = [(b[0] - a[0]) * narrow, b[1] - a[1]];
    const length = dx * dx + dy * dy || 1;
    let [worst, at] = [1, 0];
    for (let i = from + 1; i < to; i++) {
      const [x, y] = [(ring[i]![0] - a[0]) * narrow, ring[i]![1] - a[1]];
      const along = Math.max(0, Math.min(1, (x * dx + y * dy) / length));
      const off = Math.hypot(x - along * dx, y - along * dy) / allowed[i]!;
      if (off > worst) [worst, at] = [off, i];
    }
    if (at) {
      kept.add(at);
      spans.push([from, at], [at, to]);
    }
  }
  return [...kept].sort((a, b) => a - b).map((i) => ring[i]!);
}

/** Google's polyline encoding with four decimals (11 m), latitude first. */
function encode(ring: Point[]) {
  let [out, lastLat, lastLng] = ["", 0, 0];
  const add = (delta: number) => {
    let v = delta < 0 ? ~(delta << 1) : delta << 1;
    for (; v >= 32; v >>= 5) out += String.fromCharCode((32 | (v & 31)) + 63);
    out += String.fromCharCode(v + 63);
  };
  for (const at of ring) {
    const [lng, lat] = [Math.round(at[0] * 1e4), Math.round(at[1] * 1e4)];
    add(lat - lastLat);
    add(lng - lastLng);
    [lastLat, lastLng] = [lat, lng];
  }
  return out;
}

const [china, hongKong, macau] = await Promise.all([270056, 913110, 1867188].map(ringsOf));
const mainland = simplify(china![0]!, tolerance);
const except = [
  simplify(hongKong![0]!, () => 0.0005),
  simplify(macau![0]!, () => 0.0003),
  ...china!
    .filter(isOffFujian)
    .map((ring) => simplify(ring, () => 0.004))
    .filter((ring) => ring.length > 3),
];
console.log(`mainland ${mainland.length} points, except ${except.map((ring) => ring.length).join(", ")}`);
const json = `${JSON.stringify({ mainland: encode(mainland), except: except.map(encode) }, null, 2)}\n`;
for (const path of outputs) writeFileSync(new URL(path, import.meta.url), json);
