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

/** Longer Stops first, then in the order of the route. */
export const byNights = (a: MapMarker, b: MapMarker) =>
  (b.nights ?? 0) - (a.nights ?? 0) || (a.number ?? 0) - (b.number ?? 0);

/**
 * Where the Stops' tiles stand, for a world `512 × 2^step` px wide. Stops never merge into a group:
 * where you are lies on top, then what you picked, then the longer Stop, and a tile that would be
 * covered is moved aside until it can be seen and clicked. That also tells two Stops in the same city apart.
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
  const placed: { id: string; at: Point }[] = [];
  const stacked = new Map<string, Stacked>();
  stops.forEach((stop, i) => {
    const p = mercator(stop.position);
    const own = { x: p.x * world, y: p.y * world };
    let at = own;
    // Each step aside may meet a third tile; a handful of tries settles what a real route has.
    for (let tries = 0; tries < 8; tries++) {
      const near = placed.find((o) => Math.hypot(o.at.x - at.x, o.at.y - at.y) < APART - 0.01);
      if (!near) break;
      const [dx, dy] = [at.x - near.at.x, at.y - near.at.y];
      const distance = Math.hypot(dx, dy);
      at =
        distance < 0.5
          ? { x: near.at.x + APART, y: near.at.y }
          : { x: near.at.x + (dx / distance) * APART, y: near.at.y + (dy / distance) * APART };
    }
    placed.push({ id: stop.id, at });
    stacked.set(stop.id, { x: at.x - own.x, y: at.y - own.y, z: stops.length - i, crowded: false });
  });
  for (const a of placed)
    if (placed.some((b) => b !== a && Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y) < CROWDED))
      stacked.get(a.id)!.crowded = true;
  return stacked;
}
