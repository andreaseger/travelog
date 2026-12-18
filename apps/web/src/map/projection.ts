import type { LatLng, MapLine, MapMarker } from "./types.ts";

export type Point = { x: number; y: number };
export type Bounds = { north: number; south: number; east: number; west: number };

/** Web Mercator, scaled to 0..1 for the whole world: x grows east, y grows south. */
export function mercator({ lat, lng }: LatLng): Point {
  const clamped = Math.max(-85, Math.min(85, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: (lng + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}

/** The inverse of `mercator`. */
export function unmercator({ x, y }: Point): LatLng {
  const n = Math.PI * (1 - 2 * y);
  return { lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, lng: x * 360 - 180 };
}

export function boundsOf(points: readonly LatLng[]): Bounds | null {
  if (points.length === 0) return null;
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const { lat, lng } of points) {
    north = Math.max(north, lat);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    west = Math.min(west, lng);
  }
  return { north, south, east, west };
}

/** Every coordinate the given markers and lines touch, limited to `ids` when given. */
export function pointsOf(
  markers: readonly MapMarker[],
  lines: readonly MapLine[],
  ids?: readonly string[],
): LatLng[] {
  const keep = ids ? new Set(ids) : null;
  return [
    ...markers.filter((m) => !keep || keep.has(m.id)).map((m) => m.position),
    ...lines.filter((l) => !keep || keep.has(l.id)).flatMap((l) => l.path),
  ];
}

/** About a city block each side, so a single point doesn't zoom in forever. */
const MIN_SPAN = 0.004 / 360;

/**
 * A projection that fits `bounds` into a `width` × `height` box with `padding` on each side,
 * keeping the aspect ratio and centring the shorter side.
 */
export type Padding = number | Sides;

/**
 * Room kept free around the fitted markers: more on the right, where the number badges, labels
 * and the zoom buttons sit.
 */
export const FIT_PADDING = { top: 48, right: 104, bottom: 56, left: 48 } as const;

export type Sides = { top: number; right: number; bottom: number; left: number };

/** FIT_PADDING plus room the caller keeps clear, such as a sheet over the bottom of the map. */
export function fitPadding(extra: Partial<Sides> = {}): Sides {
  return {
    top: FIT_PADDING.top + (extra.top ?? 0),
    right: FIT_PADDING.right + (extra.right ?? 0),
    bottom: FIT_PADDING.bottom + (extra.bottom ?? 0),
    left: FIT_PADDING.left + (extra.left ?? 0),
  };
}

export function fitProjection(bounds: Bounds, width: number, height: number, padding: Padding = 48) {
  const pad =
    typeof padding === "number" ? { top: padding, right: padding, bottom: padding, left: padding } : padding;
  const nw = mercator({ lat: bounds.north, lng: bounds.west });
  const se = mercator({ lat: bounds.south, lng: bounds.east });
  const spanX = Math.max(se.x - nw.x, MIN_SPAN);
  const spanY = Math.max(se.y - nw.y, MIN_SPAN);
  const innerW = Math.max(1, width - pad.left - pad.right);
  const innerH = Math.max(1, height - pad.top - pad.bottom);
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const centre = { x: (nw.x + se.x) / 2, y: (nw.y + se.y) / 2 };
  // The middle of the padded box, not of the whole map.
  const midX = pad.left + innerW / 2;
  const midY = pad.top + innerH / 2;
  return {
    scale,
    project: (position: LatLng): Point => {
      const p = mercator(position);
      return { x: midX + (p.x - centre.x) * scale, y: midY + (p.y - centre.y) * scale };
    },
    /** The coordinates under a point in the box, e.g. where the map was clicked. */
    unproject: (point: Point): LatLng =>
      unmercator({ x: centre.x + (point.x - midX) / scale, y: centre.y + (point.y - midY) / scale }),
  };
}

/**
 * A flight as a curved arc from `a` to `b` (screen points): a quadratic curve whose middle is
 * pushed sideways by `bend` × the distance, always to the left of the direction of travel.
 */
export function arcControlPoint(a: Point, b: Point, bend = 0.22): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return { x: (a.x + b.x) / 2 + dy * bend, y: (a.y + b.y) / 2 - dx * bend };
}

export function arcPath(a: Point, b: Point, bend?: number): string {
  const c = arcControlPoint(a, b, bend);
  return `M${a.x} ${a.y}Q${c.x} ${c.y} ${b.x} ${b.y}`;
}

/** The same arc as coordinates, for renderers that draw polylines in lat/lng. */
export function arcLatLngs(a: LatLng, b: LatLng, steps = 32, bend?: number): LatLng[] {
  // lng is x and -lat is y, so "left of travel" matches the screen arc.
  const c = arcControlPoint({ x: a.lng, y: -a.lat }, { x: b.lng, y: -b.lat }, bend);
  const out: LatLng[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      lng: u * u * a.lng + 2 * u * t * c.x + t * t * b.lng,
      lat: -(u * u * -a.lat + 2 * u * t * c.y + t * t * -b.lat),
    });
  }
  return out;
}
