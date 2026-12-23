import { arcLatLngs, mercator, type Point } from "./projection.ts";
import { byNights, stackStops } from "./stackStops.ts";
import type { LatLng, MapLine, MapMarker } from "./types.ts";

/** Which side of its marker a name stands on. */
export type LabelSide = "right" | "left" | "below" | "above";

/** Where a marker's name stands; with a `width` in px, that is all the room it has, without its time. */
export type Label = { side: LabelSide; width?: number };

type Box = { left: number; right: number; top: number; bottom: number };

/** Rough width of a character of Inter at 13 px, and of one of a CJK script. */
const CHAR = 7.4;
const WIDE = 13;
const HEIGHT = 16;
/** Between a marker and its name: beside it, and above or below it. */
const GAP = 8;
const GAP_Y = 4;
/** The world is this wide in px at zoom step 0 (see groupMarkers.ts). */
const WORLD_PX = 512;
/** What a name too long for its place is cut to: about 20, 16 and 12 letters. */
const CUTS = [150, 120, 90];
const SIDES = ["right", "left", "below", "above"] as const;

export const textWidth = (text: string) =>
  Array.from(text, (char) => (char > "\u2e80" ? WIDE : CHAR)).reduce((sum, w) => sum + w, 0);

/** Half the size of a marker, in px. */
export function markerRadius(marker: MapMarker, selected = false): number {
  if (marker.kind === "stop") return selected ? 14 : 12;
  if (marker.kind === "stopover") return selected ? 7 : 5;
  if (marker.kind === "stay") return selected ? 23 : 21; // with its halo
  if (selected || marker.kind === "nextUp") return 18;
  if (marker.kind === "ideaDot") return 3;
  return 14;
}

/** Whose name comes first where there isn't room for all; null for those that never show it. */
function rank(marker: MapMarker, kept: boolean): number | null {
  if (kept || marker.kind === "preview") return 0;
  if (marker.kind === "stop") return 1;
  if (marker.kind === "nextUp") return 2;
  if (marker.kind === "stopover" || marker.kind === "stay") return 3;
  if (marker.faded || marker.unnamed) return null;
  if (marker.kind === "visit" || marker.kind === "idea") return 4;
  if (marker.kind === "done") return 5;
  return null;
}

/** Where you are, then the longer Stops. */
const byStop = (a: MapMarker, b: MapMarker) =>
  Number(b.when === "now") - Number(a.when === "now") || byNights(a, b);

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Whether a name covers a marker; the corners of a round one are free. */
const covers = (name: Box, { x, y, r, round }: { x: number; y: number; r: number; round: boolean }) =>
  round
    ? Math.hypot(
        x - Math.min(Math.max(x, name.left), name.right),
        y - Math.min(Math.max(y, name.top), name.bottom),
      ) < r
    : overlaps(name, { left: x - r, right: x + r, top: y - r, bottom: y + r });

/** Whether the line from `a` to `b` goes through the box (Liang and Barsky's clipping). */
function crosses(box: Box, a: Point, b: Point): boolean {
  let [from, to] = [0, 1];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  for (const [p, q] of [
    [-dx, a.x - box.left],
    [dx, box.right - a.x],
    [-dy, a.y - box.top],
    [dy, box.bottom - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
    if (from > to) return false;
  }
  return true;
}

/**
 * Which markers show their name, and on which side, for a world `512 × 2^step` px wide. The first
 * side that is free of markers, names and lines. A Stop's or a Stopover's may cross a Leg if it has
 * to, and a Visit still to come is cut to the room there is. Two names never lie over each other: the
 * less important one is left out (what you picked, then where you are, then Stops by their nights, then
 * what is next up, then the Stay, then places, those done last). The first few may lie over a single place's marker,
 * never over a Stop's or a group's, and none over `taken`: what lies on the map itself, such as its
 * zoom buttons, by two of its corners. A name that is left out is in the tooltip and in the list beside the map.
 */
export function labelSides(
  markers: readonly MapMarker[],
  step: number,
  keep: readonly (string | null | undefined)[] = [],
  lines: readonly MapLine[] = [],
  taken: readonly (readonly [LatLng, LatLng])[] = [],
): Map<string, Label> {
  const world = WORLD_PX * 2 ** step;
  const px = (at: { lat: number; lng: number }): Point => {
    const { x, y } = mercator(at);
    return { x: x * world, y: y * world };
  };
  const stacked = stackStops(markers, step, keep);
  const placed = markers.map((marker) => {
    const at = px(marker.position);
    const moved = stacked.get(marker.id);
    const kept = keep.includes(marker.id);
    return {
      marker,
      x: at.x + (moved?.x ?? 0),
      y: at.y + (moved?.y ?? 0),
      r: markerRadius(marker, kept),
      rank: rank(marker, kept),
    };
  });
  const tiles = placed
    // A dot in the background doesn't push a name away.
    .filter(({ marker }) => marker.kind !== "ideaDot")
    .map(({ marker, x, y, r }) => ({
      id: marker.id,
      kind: marker.kind,
      at: { x, y, r, round: marker.kind === "cluster" || marker.kind === "stay" || marker.kind === "you" },
    }));
  const pathsOf = (own: readonly MapLine[]) =>
    own.map((line) =>
      (line.kind === "leg" && line.flight && line.path.length >= 2
        ? arcLatLngs(line.path[0]!, line.path.at(-1)!)
        : line.path
      ).map(px),
    );
  const paths = pathsOf(lines.filter((line) => line.kind !== "ring"));
  const hops = pathsOf(lines.filter((line) => line.kind === "hop"));
  const crossed = (own: readonly Point[][], box: Box) =>
    own.some((path) => path.some((p, i) => i > 0 && crosses(box, path[i - 1]!, p)));
  const onLine = (box: Box) => crossed(paths, box);
  const onHop = (box: Box) => crossed(hops, box);
  // From the start as if names stood there already.
  const names = taken.map(([a, b]): Box => {
    const [p, q] = [px(a), px(b)];
    return {
      left: Math.min(p.x, q.x),
      right: Math.max(p.x, q.x),
      top: Math.min(p.y, q.y),
      bottom: Math.max(p.y, q.y),
    };
  });
  const sides = new Map<string, Label>();
  for (const { marker, x, y, r, rank: order } of placed
    .filter((p) => p.rank !== null)
    .sort((a, b) => a.rank! - b.rank! || (a.rank! === 1 ? byStop(a.marker, b.marker) : 0))) {
    const name = textWidth([marker.label, marker.local?.text].filter(Boolean).join(" "));
    const full = marker.time ? name + textWidth(` ${marker.time}`) : name;
    const box = (side: LabelSide, width = full): Box => {
      if (side === "right" || side === "left") {
        const left = side === "right" ? x + r + GAP : x - r - GAP - width;
        return { left, right: left + width, top: y - HEIGHT / 2, bottom: y + HEIGHT / 2 };
      }
      const top = side === "below" ? y + r + GAP_Y : y - r - GAP_Y - HEIGHT;
      return { left: x - width / 2, right: x + width / 2, top, bottom: top + HEIGHT };
    };
    const others = tiles.filter((t) => t.id !== marker.id);
    const single = (kind: MapMarker["kind"]) => kind !== "stop" && kind !== "cluster";
    const noName = SIDES.filter((s) => !names.some((n) => overlaps(box(s), n)));
    const clear = noName.filter((s) => !others.some((t) => covers(box(s), t.at)));
    const side =
      clear.find((s) => !onLine(box(s))) ??
      // A Leg is thin enough to read a name on it, the way through a day isn't.
      (order! <= 3 ? clear.find((s) => order! <= 2 || !onHop(box(s))) : undefined) ??
      (order! <= 2
        ? noName.find((s) => !others.some((t) => !single(t.kind) && covers(box(s), t.at)))
        : undefined) ??
      (order === 0 ? noName[0] : undefined);
    let label: Label | undefined = side && { side };
    if (!label && marker.kind === "visit") {
      const free = (b: Box) =>
        !names.some((n) => overlaps(b, n)) && !others.some((t) => covers(b, t.at)) && !onLine(b);
      for (const width of [name, ...CUTS.filter((cut) => cut < name)]) {
        const beside = (["right", "left"] as const).find((s) => free(box(s, width)));
        if (!beside) continue;
        label = { side: beside, width };
        break;
      }
    }
    if (!label) continue;
    sides.set(marker.id, label);
    names.push(box(label.side, label.width));
  }
  return sides;
}
