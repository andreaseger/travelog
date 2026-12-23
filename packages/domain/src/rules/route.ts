import type { SegmentMode } from "../schema/trip.ts";
import { addDays } from "./dates.ts";
import type { Area } from "./nearness.ts";

// The slices of the route the rules work on. Database rows fit these shapes, and so does the web
// app's cached copy, so the same rules run on both sides.

export type RouteTrip = { startDate: string; endDate: string };

export type RouteStop = {
  id: string;
  position: number;
  destinationId: string;
  arriveDate: string;
  departDate: string;
};

export type RouteStay = {
  id: string;
  stopId: string;
  name: string;
  checkInDate: string;
  checkOutDate: string;
  bookingStatus: string;
};

/** A null Stop is Home. */
export type RouteLeg = {
  id: string;
  fromStopId: string | null;
  toStopId: string | null;
  /** Chosen for the whole Leg, or for its rides up to the first Stopover it ends at. */
  selectedOptionId: string | null;
  /** Everything chosen on the Leg in the order it is travelled (see `chosenOptions`). */
  optionIds?: readonly string[];
};

export type RouteLegOption = {
  id: string;
  legId: string;
  /** The stored Stopovers its rides start and end at; null is the Leg's own Stop. */
  fromStopoverId?: string | null;
  toStopoverId?: string | null;
  bookingStatus: string;
  /** Names the vehicle in the To-do to book it ("Book the train…"). */
  mode?: SegmentMode | null;
};

export type RouteSegment = {
  id: string;
  mode?: SegmentMode;
  legOptionId: string;
  position: number;
  fromName: string;
  toName: string;
  departDate: string;
  departTime: string;
  departTz: string;
  arriveDate: string;
  arriveTime: string;
  arriveTz: string;
  /** A Destination visited after this Segment, before the next one. */
  stopoverDestinationId?: string | null;
};

/**
 * A Day Plan entry, for checking it still fits the route. A Visit has its Idea's location, pin and
 * area; a note has none of them.
 */
export type RouteEntry = {
  id: string;
  kind: "visit" | "note";
  date: string;
  name: string;
  /** The Destination its Idea is kept with. */
  destinationId: string | null;
  lat: number | null;
  lng: number | null;
  area: Area | null;
  /** Accepted as a Day Trip from this Destination, however far it is. */
  dayTripFromId: string | null;
};

export function sortStops<T extends { position: number }>(stops: readonly T[]): T[] {
  return [...stops].sort((a, b) => a.position - b.position);
}

export function nightsOf(stop: { arriveDate: string; departDate: string }): string[] {
  const nights: string[] = [];
  for (let d = stop.arriveDate; d < stop.departDate; d = addDays(d, 1)) nights.push(d);
  return nights;
}

/**
 * Whether a Leg still connects two consecutive Stops of the route (Home counts at both ends). A Leg
 * left behind by a reorder is off the route: it generates a To-do, and its Segments no longer make
 * Travel Days, Day Plan blocks, calendar events or count in the total.
 */
export function onRoute(stops: readonly { id: string; position: number }[]): (leg: RouteLeg) => boolean {
  const ids: (string | null)[] = [null, ...sortStops(stops).map((s) => s.id), null];
  const pairs = new Set(ids.slice(1).map((to, i) => `${ids[i]}|${to}`));
  return (leg) => pairs.has(`${leg.fromStopId}|${leg.toStopId}`);
}

/** The Segments people actually travel: those of the selected Leg Options of each Leg on the route. */
export function travelSegments<S extends RouteSegment>(input: {
  stops: readonly RouteStop[];
  legs: readonly RouteLeg[];
  segments: readonly S[];
}): S[] {
  const legs = input.legs.filter(onRoute(input.stops));
  return [...selectedSegmentsByLeg(legs, input.segments).values()].flat();
}

/** Segments of each Leg's selected Leg Options, in order. */
export function selectedSegmentsByLeg<S extends RouteSegment>(
  legs: readonly RouteLeg[],
  segments: readonly S[],
): Map<string, S[]> {
  const out = new Map<string, S[]>();
  for (const leg of legs) {
    const chosen = leg.optionIds ?? (leg.selectedOptionId ? [leg.selectedOptionId] : []);
    if (chosen.length === 0) continue;
    const segs = chosen.flatMap((id) =>
      segments.filter((s) => s.legOptionId === id).sort((a, b) => a.position - b.position),
    );
    out.set(leg.id, segs);
  }
  return out;
}

/** The pairs a route needs a Leg for: Home → first Stop, each Stop → the next, last Stop → Home. */
export function routePairs(
  stops: readonly { id: string; position: number }[],
): [string | null, string | null][] {
  if (stops.length === 0) return [];
  const ids: (string | null)[] = [null, ...sortStops(stops).map((s) => s.id), null];
  return ids.slice(1).map((to, i) => [ids[i]!, to]);
}

/**
 * What keeps every pair of neighbours on the route connected by a Leg: the pairs without one get a
 * new, empty Leg, and an empty Leg (no Leg Options, nothing written on it) whose Stops are no
 * longer neighbours goes. A Leg that holds anything stays, off the route, for the user to decide.
 */
export function legChanges<L extends RouteLeg>(input: {
  stops: readonly { id: string; position: number }[];
  legs: readonly L[];
  /** Legs with nothing added to them, so they can go without losing anything. */
  isEmpty: (leg: L) => boolean;
}): { add: { fromStopId: string | null; toStopId: string | null }[]; remove: string[] } {
  const isOnRoute = onRoute(input.stops);
  const has = (from: string | null, to: string | null) =>
    input.legs.some((l) => l.fromStopId === from && l.toStopId === to);
  return {
    add: routePairs(input.stops)
      .filter(([from, to]) => !has(from, to))
      .map(([fromStopId, toStopId]) => ({ fromStopId, toStopId })),
    remove: input.legs.filter((l) => !isOnRoute(l) && input.isEmpty(l)).map((l) => l.id),
  };
}
