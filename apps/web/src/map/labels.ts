import { mercator } from "./projection.ts";
import type { MapMarker } from "./types.ts";

/** Which side of its marker a name stands on. */
export type LabelSide = "right" | "left";

type Box = { left: number; right: number; top: number; bottom: number };

/** Rough width of a character of Inter at 13 px, and of one of a CJK script. */
const CHAR = 7.4;
const WIDE = 13;
const HEIGHT = 16;
/** Between a marker and its name. */
const GAP = 8;
/** The world is this wide in px at zoom step 0 (see groupMarkers.ts). */
const WORLD_PX = 512;

export const textWidth = (text: string) =>
  Array.from(text, (char) => (char > "\u2e80" ? WIDE : CHAR)).reduce((sum, w) => sum + w, 0);

/** Half the size of a marker, in px. */
export function markerRadius(marker: MapMarker, selected = false): number {
  if (selected || marker.kind === "nextUp") return 18;
  if (marker.kind === "stop") return 12;
  if (marker.kind === "stopover") return 5;
  if (marker.kind === "ideaDot") return 3;
  return 14;
}

/** Those whose name says where you are or what you picked always show it, first in line for room. */
function rank(marker: MapMarker, kept: boolean): number | null {
  if (kept || marker.kind === "preview") return 0;
  if (marker.kind === "stop") return 1;
  if (marker.kind === "nextUp") return 2;
  if (marker.kind === "stopover") return 3;
  if (marker.faded) return null;
  if (marker.kind === "visit" || marker.kind === "idea") return 4;
  if (marker.kind === "done") return 5;
  return null;
}

/**
 * Which markers show their name, and on which side, for a world `512 × 2^step` px wide: the right if
 * it is free, else the left. A name that would lie over a marker or another name is left out, except
 * those that always show. The rest have it in their tooltip and in the list beside the map.
 */
export function labelSides(
  markers: readonly MapMarker[],
  step: number,
  keep: readonly (string | null | undefined)[] = [],
): Map<string, LabelSide> {
  const world = WORLD_PX * 2 ** step;
  const placed = markers.map((marker) => {
    const { x, y } = mercator(marker.position);
    const kept = keep.includes(marker.id);
    const r = markerRadius(marker, kept);
    return { marker, x: x * world, y: y * world, r, rank: rank(marker, kept) };
  });
  const taken: (Box & { id?: string })[] = placed
    // A dot in the background doesn't push a name away.
    .filter(({ marker }) => marker.kind !== "ideaDot")
    .map(({ marker, x, y, r }) => ({ id: marker.id, left: x - r, right: x + r, top: y - r, bottom: y + r }));
  const free = (box: Box, own: string) =>
    !taken.some(
      (t) =>
        t.id !== own && box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top,
    );
  const sides = new Map<string, LabelSide>();
  for (const { marker, x, y, r, rank: order } of placed
    .filter((p) => p.rank !== null)
    .sort((a, b) => a.rank! - b.rank!)) {
    const width = textWidth(marker.local ? `${marker.label} ${marker.local.text}` : marker.label);
    const box = (side: LabelSide): Box => ({
      left: side === "right" ? x + r + GAP : x - r - GAP - width,
      right: side === "right" ? x + r + GAP + width : x - r - GAP,
      top: y - HEIGHT / 2,
      bottom: y + HEIGHT / 2,
    });
    const side = (["right", "left"] as const).find((s) => free(box(s), marker.id));
    if (!side && order! > 2) continue;
    sides.set(marker.id, side ?? "right");
    taken.push(box(side ?? "right"));
  }
  return sides;
}
