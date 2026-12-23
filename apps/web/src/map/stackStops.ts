import { mercator, type Point } from "./projection.ts";
import type { MapMarker } from "./types.ts";

/** How a Stop's tile stands on a crowded map: moved a little in px, and how high it lies. */
export type Stacked = {
  x: number;
  y: number;
  z: number;
  /** Another tile is so near that only the tile itself may take the click, not the space around it. */
  crowded: boolean;
};

/** Tiles are 24 px: this far apart, most of the one below shows and can be clicked. */
const APART = 20;
/** Within this, the space around a tile (10 px on each side) reaches onto the other tile. */
const CROWDED = 34;
/** The world is this wide in px at zoom step 0 (see groupMarkers.ts). */
const WORLD_PX = 512;

/** Two tiles of a day stand side by side; one that is done may lie halfway under another. */
const AIR = 2;

/** Longer Stops first, then in the order of the route. */
export const byNights = (a: MapMarker, b: MapMarker) =>
  (b.nights ?? 0) - (a.nights ?? 0) || (a.number ?? 0) - (b.number ?? 0);

/** Who stands where it is first, among a day's own places; null for the rest. */
const dayLevel = (m: MapMarker) => {
  if (m.kind === "stay") return 0;
  if (m.kind === "nextUp") return 1;
  if (m.kind === "cluster") return 4;
  if (m.number === undefined) return null;
  return m.kind === "visit" ? 2 : m.kind === "done" ? 3 : null;
};

/**
 * Where the Stops' tiles stand, for a world `512 × 2^step` px wide. Stops never merge into a group:
 * where you are lies on top, then what you picked, then the longer Stop, and a tile that would be
 * covered is moved aside until it can be seen and clicked. That also tells two Stops in the same city apart.
 *
 * A day's Stay and numbered Visits likewise: the Stay stays where it is, then what is next up, then
 * the Visits in order, those done, and groups last. Selecting one brings it to the top, without moving any.
 */
export function stackStops(
  markers: readonly MapMarker[],
  step: number,
  keep: readonly (string | null | undefined)[] = [],
): Map<string, Stacked> {
  const world = WORLD_PX * 2 ** step;
  const level = (m: MapMarker) => (m.when === "now" ? 0 : keep.includes(m.id) ? 1 : 2);
  const stops = markers
    .filter((m) => m.kind === "stop")
    .sort((a, b) => level(a) - level(b) || byNights(a, b));
  const day = markers
    .filter((m) => dayLevel(m) !== null)
    .sort((a, b) => dayLevel(a)! - dayLevel(b)! || (a.number ?? 0) - (b.number ?? 0));
  const all = [...stops, ...day];
  const placed: { id: string; at: Point; r: number }[] = [];
  const stacked = new Map<string, Stacked>();
  all.forEach((stop, i) => {
    const p = mercator(stop.position);
    const own = { x: p.x * world, y: p.y * world };
    let at = own;
    // Each step aside may meet a third tile; a handful of tries settles what a real route has.
    const r = stop.kind === "stay" ? 21 : stop.kind === "nextUp" ? 18 : 14;
    const apartFrom = (o: { r: number }) =>
      stop.kind === "stop" || stop.kind === "done" ? APART + o.r - 14 : r + o.r + AIR;
    for (let tries = 0; tries < 8; tries++) {
      const near = placed.find((o) => Math.hypot(o.at.x - at.x, o.at.y - at.y) < apartFrom(o) - 0.01);
      if (!near) break;
      const apart = apartFrom(near);
      const [dx, dy] = [at.x - near.at.x, at.y - near.at.y];
      const distance = Math.hypot(dx, dy);
      at =
        distance < 0.5
          ? { x: near.at.x + apart, y: near.at.y }
          : { x: near.at.x + (dx / distance) * apart, y: near.at.y + (dy / distance) * apart };
    }
    placed.push({ id: stop.id, at, r });
    const top = stop.kind !== "stop" && keep.includes(stop.id) ? all.length : 0;
    stacked.set(stop.id, { x: at.x - own.x, y: at.y - own.y, z: all.length - i + top, crowded: false });
  });
  for (const a of placed)
    if (placed.some((b) => b !== a && Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y) < CROWDED))
      stacked.get(a.id)!.crowded = true;
  return stacked;
}
