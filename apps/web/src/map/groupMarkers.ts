import { mercator, type Bounds, boundsOf, type Point } from "./projection.ts";
import type { MapMarker } from "./types.ts";

/** A tile's 28 px with some air, also between two zoom steps. */
const APART = 36;
/** Closer than this in px, two places can't be told apart; dots are smaller than tiles. */
const apartOf = (marker: MapMarker) => {
  if (marker.kind === "ideaDot") return 18;
  if (marker.kind === "idea") return APART;
  // A numbered Visit is a part of the day's plan, which always shows whole.
  return (marker.kind === "visit" || marker.kind === "done") && marker.number === undefined ? APART : null;
};
/** The world is this wide in px at street level, where nothing is grouped any more. */
const STREETS_PX = 512 * 2 ** 16;

/** Zoom steps at which grouping is worked out again, so it doesn't change with every frame. */
export const zoomStep = (worldPx: number) => Math.round(Math.log2(worldPx / 512) * 2) / 2;

/**
 * Puts places that would lie over each other into one marker with their count, for a world `512 ×
 * 2^step` px wide. A group stands where its first place is, as far from the others as single places
 * are. Everything else, and the markers in `keep`, stay as they are. `members` has the
 * bounds of each group, to zoom in on.
 */
export function groupMarkers(
  markers: readonly MapMarker[],
  step: number,
  keep: readonly (string | null | undefined)[] = [],
): { markers: MapMarker[]; members: Map<string, Bounds> } {
  const world = 512 * 2 ** step;
  const members = new Map<string, Bounds>();
  if (world >= STREETS_PX) return { markers: [...markers], members };
  type Group = { at: Point; ideas: MapMarker[] };
  const cells = new Map<string, Group[]>();
  const groups: Group[] = [];
  const others: MapMarker[] = [];
  for (const marker of markers) {
    const apart = apartOf(marker);
    if (apart === null || keep.includes(marker.id)) {
      others.push(marker);
      continue;
    }
    const { x, y } = mercator(marker.position);
    const at = { x: x * world, y: y * world };
    const [column, row] = [Math.floor(at.x / apart), Math.floor(at.y / apart)];
    let own: Group | undefined;
    for (let dx = -1; dx <= 1 && !own; dx++)
      for (let dy = -1; dy <= 1 && !own; dy++)
        own = cells
          .get(`${column + dx},${row + dy}`)
          ?.find((g) => Math.hypot(g.at.x - at.x, g.at.y - at.y) < apart);
    if (own) {
      own.ideas.push(marker);
      continue;
    }
    own = { at, ideas: [marker] };
    groups.push(own);
    const key = `${column},${row}`;
    cells.set(key, [...(cells.get(key) ?? []), own]);
  }
  const grouped = groups.map(({ ideas }): MapMarker => {
    const [first] = ideas as [MapMarker];
    if (ideas.length === 1) return first;
    const id = `cluster:${first.id}`;
    members.set(id, boundsOf(ideas.map((i) => i.position))!);
    const label = `${first.label} and ${ideas.length - 1} more`;
    // In the background a count would be louder than the Stops.
    if (first.kind === "ideaDot") return { ...first, id, label };
    return {
      id,
      kind: "cluster",
      position: first.position,
      label,
      number: ideas.length,
      faded: ideas.every((i) => i.faded),
      open: ideas.some((i) => i.kind === "idea") && !ideas.some((i) => i.kind === "visit"),
      when: ideas.every((i) => i.kind === "done" || i.when === "past") ? "past" : undefined,
    };
  });
  // The quiet ones first, so that Stops and Visits lie over them.
  return { markers: [...grouped, ...others], members };
}
