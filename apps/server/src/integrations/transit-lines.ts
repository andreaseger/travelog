import { distanceMeters } from "@travelog/domain/rules";
import type { LatLng, TransitLine, TransitMode } from "./types.ts";

// Turns OpenStreetMap's route relations into lines to draw (ADR 0005). A line has a relation for each
// direction and variant, each made of hundreds of ways on its own track: one path is kept where they
// run side by side, cut to the box, with only the points that show.

export type Box = { south: number; west: number; north: number; east: number };
/** Longitude first, as in GeoJSON. */
type Position = [number, number];

export type RouteRelation = {
  tags?: Record<string, string>;
  members?: {
    type: string;
    role?: string;
    /** A point outside the asked box is null. */
    geometry?: ({ lat: number; lon: number } | null)[];
  }[];
};

/** Tracks this near to a path already kept are the same line, there and back or in a station. */
const SAME_M = 60;
/** Points this far apart at most while paths are compared. */
const STEP_M = 40;
/** A leftover shorter than this is a siding or a crossover. */
const MIN_M = 250;
/** How far a drawn line may be off its track. */
const TOLERANCE_M = 8;
const METRES_PER_DEGREE = 111_320;

/** The square around a place, `km` from its middle to each side. */
export function boxAround({ lat, lng }: LatLng, km: number): Box {
  const dLat = (km * 1000) / METRES_PER_DEGREE;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  return { south: lat - dLat, west: lng - dLng, north: lat + dLat, east: lng + dLng };
}

/**
 * A colour as `#rrggbb`, or null for anything but a hex code or a CSS name: it is typed by anybody,
 * and ends up in the map's style.
 */
export function strictColour(value: string | undefined): string | null {
  const text = value?.trim().toLowerCase() ?? "";
  if (!/^(#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,20})$/.test(text)) return null;
  if (text === "transparent" || text === "currentcolor") return null;
  return Bun.color(text, "hex")?.toLowerCase() ?? null;
}

/** "Osaka Metro Midosuji Line (Esaka => Nakamozu)" → "Osaka Metro Midosuji Line". */
const withoutDirection = (name: string) => name.replace(/\s*([（(:：]|=>|-->|→).*$/, "").trim();

const metres = ([aLng, aLat]: Position, [bLng, bLat]: Position) =>
  distanceMeters({ lat: aLat, lng: aLng }, { lat: bLat, lng: bLng });
const lengthOf = (path: readonly Position[]) =>
  path.reduce((sum, p, i) => (i ? sum + metres(path[i - 1]!, p) : 0), 0);

/** Joins ways that share an end into paths as long as they get. */
function joinWays(ways: readonly Position[][]): Position[][] {
  const key = (p: Position) => p.join();
  const ends = new Map<string, Set<number>>();
  ways.forEach((way, i) => {
    for (const end of [way[0]!, way.at(-1)!]) {
      const at = ends.get(key(end)) ?? new Set();
      ends.set(key(end), at.add(i));
    }
  });
  const used = new Set<number>();
  /** The rest of the path from its last point on. */
  const follow = (path: Position[]) => {
    for (;;) {
      const end = key(path.at(-1)!);
      const next = [...(ends.get(end) ?? [])].find((i) => !used.has(i));
      if (next === undefined) return path;
      used.add(next);
      const way = ways[next]!;
      path.push(...(key(way[0]!) === end ? way : way.toReversed()).slice(1));
    }
  };
  return ways.flatMap((way, i) => {
    if (used.has(i)) return [];
    used.add(i);
    return [follow(follow([...way]).toReversed())];
  });
}

/** Adds points so that none are farther apart than STEP_M: tunnels have few. */
function densify(path: readonly Position[]): Position[] {
  return path.flatMap((p, i) => {
    const before = path[i - 1];
    if (!before) return [p];
    const steps = Math.ceil(metres(before, p) / STEP_M);
    return Array.from({ length: Math.max(1, steps) }, (_, k): Position => {
      const t = (k + 1) / Math.max(1, steps);
      return [before[0] + (p[0] - before[0]) * t, before[1] + (p[1] - before[1]) * t];
    });
  });
}

/** The parts of a path whose points pass. */
function runs(path: readonly Position[], passes: (p: Position) => boolean): Position[][] {
  const out: Position[][] = [];
  let open: Position[] | null = null;
  for (const p of path) {
    if (!passes(p)) open = null;
    else if (open) open.push(p);
    else out.push((open = [p]));
  }
  return out;
}

/** Leaves out points that lie within `tolerance` metres of the line without them (Douglas and Peucker). */
function simplify(path: readonly Position[], tolerance: number): Position[] {
  const lngScale = METRES_PER_DEGREE * Math.cos((path[0]![1] * Math.PI) / 180);
  const flat = path.map(([lng, lat]) => [lng * lngScale, lat * METRES_PER_DEGREE] as const);
  const keep = new Set([0, path.length - 1]);
  const open: [number, number][] = [[0, path.length - 1]];
  for (let span = open.pop(); span; span = open.pop()) {
    const [from, to] = span;
    const [a, b] = [flat[from]!, flat[to]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length2 = dx * dx + dy * dy;
    let [farthest, at] = [tolerance, 0];
    for (let i = from + 1; i < to; i++) {
      const p = flat[i]!;
      const t = length2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2)) : 0;
      const off = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      if (off > farthest) [farthest, at] = [off, i];
    }
    if (!at) continue;
    keep.add(at);
    open.push([from, at], [at, to]);
  }
  return path.filter((_, i) => keep.has(i));
}

/** Remembers which spots have a path already, in cells of SAME_M or, towards the equator from `lat`, more. */
function coverage(lat: number) {
  const cell: Position = [
    SAME_M / (METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
    SAME_M / METRES_PER_DEGREE,
  ];
  const cells = new Map<string, Position[]>();
  const cellOf = (p: Position) => [Math.floor(p[0] / cell[0]), Math.floor(p[1] / cell[1])] as const;
  return {
    add(p: Position) {
      const id = cellOf(p).join();
      const own = cells.get(id);
      if (own) own.push(p);
      else cells.set(id, [p]);
    },
    has(p: Position) {
      const [x, y] = cellOf(p);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          if (cells.get(`${x + dx},${y + dy}`)?.some((q) => metres(p, q) < SAME_M)) return true;
      return false;
    },
  };
}

/** One set of paths for all directions and variants of a line: the longest, then what the others add. */
export function mergePaths(
  relations: readonly RouteRelation[],
  box: Box,
  tolerance = TOLERANCE_M,
): Position[][] {
  const inBox = ([lng, lat]: Position) =>
    lat >= box.south && lat <= box.north && lng >= box.west && lng <= box.east;
  const paths = relations
    .flatMap((relation) =>
      joinWays(
        (relation.members ?? []).flatMap((m) =>
          m.type !== "way" || /platform|stop/.test(m.role ?? "")
            ? []
            : // A way that leaves the box and comes back is more than one piece.
              splitAtGaps(m.geometry ?? []),
        ),
      ),
    )
    .flatMap((path) => runs(densify(path), inBox))
    .map((path) => ({ path, length: lengthOf(path) }))
    .sort((a, b) => b.length - a.length);
  const covered = coverage(Math.max(Math.abs(box.south), Math.abs(box.north)));
  const kept: Position[][] = [];
  for (const { path } of paths) {
    const open = new Set(path.filter((p) => !covered.has(p)));
    for (const run of runs(path, (p) => open.has(p))) {
      if (lengthOf(run) < MIN_M) continue;
      // Up to the path it leaves, so a branch has no gap.
      const start = path.indexOf(run[0]!);
      kept.push(path.slice(Math.max(0, start - 1), start + run.length + 1));
    }
    for (const p of path) covered.add(p);
  }
  const round = (n: number) => Math.round(n * 1e5) / 1e5;
  return kept.map((path) =>
    simplify(path, tolerance).map(([lng, lat]): Position => [round(lng), round(lat)]),
  );
}

function splitAtGaps(geometry: readonly ({ lat: number; lon: number } | null)[]): Position[][] {
  const pieces: Position[][] = [[]];
  for (const p of geometry)
    if (p) pieces.at(-1)!.push([p.lon, p.lat]);
    else pieces.push([]);
  return pieces.filter((piece) => piece.length > 1);
}

const short = (text: string | undefined, max: number) => text?.trim().slice(0, max) || null;

/** The lines in a box, from every relation of a route in it. */
export function mergeLines(relations: readonly RouteRelation[], box: Box): TransitLine[] {
  const groups = new Map<string, RouteRelation[]>();
  for (const relation of relations) {
    const { route, ref, name = "" } = relation.tags ?? {};
    const key = `${route}|${ref?.trim() || withoutDirection(name)}`;
    groups.set(key, [...(groups.get(key) ?? []), relation]);
  }
  const lines = [...groups.values()].flatMap((group) =>
    byColour(group).flatMap(({ colour, relations: own }): TransitLine[] => {
      const paths = mergePaths(own, box);
      if (!paths.length) return [];
      const tags = own[0]!.tags ?? {};
      return [
        {
          mode: tags.route as TransitMode,
          ref: short(tags.ref, 20),
          name: short(withoutDirection(tags["name:en"] ?? tags.name ?? ""), 80),
          colour,
          paths,
        },
      ];
    }),
  );
  // Drawn in this order: one without a colour is often a second entry of one that has it.
  return lines.sort((a, b) => Number(!!a.colour) - Number(!!b.colour));
}

/**
 * Two networks in a city can each have a line 1; their colours tell them apart. A variant without a
 * colour belongs to the colour most others have.
 */
function byColour(group: readonly RouteRelation[]) {
  const colours = new Map<string | null, RouteRelation[]>();
  for (const relation of group) {
    const colour = strictColour(relation.tags?.colour);
    colours.set(colour, [...(colours.get(colour) ?? []), relation]);
  }
  const sorted = [...colours]
    .flatMap(([colour, relations]) => (colour ? [{ colour: colour as string | null, relations }] : []))
    .sort((a, b) => b.relations.length - a.relations.length);
  const plain = colours.get(null) ?? [];
  if (!sorted.length) return [{ colour: null, relations: plain }];
  sorted[0]!.relations = [...sorted[0]!.relations, ...plain];
  return sorted;
}
