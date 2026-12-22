import { addDays, daysBetween, dayMonth } from "./dates.ts";
import {
  type RouteLeg,
  type RouteLegOption,
  type RouteSegment,
  type RouteStay,
  type RouteStop,
  sortStops,
} from "./route.ts";

/** "shift": later Stops move. "shorten": the next Stop absorbs the change. */
export type ResizeMode = "shift" | "shorten";

export type ResizeResult =
  | {
      ok: true;
      stops: { id: string; arriveDate: string; departDate: string }[];
      stays: { id: string; checkInDate: string; checkOutDate: string }[];
      segments: { id: string; departDate: string; arriveDate: string }[];
    }
  | { ok: false; error: string };

/**
 * Changes a Stop's number of nights. Stays and Leg Options that are not booked move along with
 * their Stops; booked ones never move, and whatever no longer fits shows up as a Conflict. The
 * Trip's dates never change: free nights before its end take up a shift, a shift past the end is
 * refused, and nights freed at the end are left without a Stop. The last Stop has no next Stop to
 * absorb the change, so both modes shift it.
 */
export function resizeStop(input: {
  trip: { endDate: string };
  stops: readonly RouteStop[];
  /** Names Stops in the refusal ("Hong Kong would end on 5 Oct…"). */
  destinationNames?: ReadonlyMap<string, string>;
  stays: readonly RouteStay[];
  legs: readonly RouteLeg[];
  options: readonly RouteLegOption[];
  segments: readonly RouteSegment[];
  stopId: string;
  nights: number;
  mode: ResizeMode;
}): ResizeResult {
  const stops = sortStops(input.stops);
  const index = stops.findIndex((s) => s.id === input.stopId);
  const stop = stops[index];
  if (!stop) return { ok: false, error: "No such Stop" };
  if (!Number.isInteger(input.nights) || input.nights < 1)
    return { ok: false, error: "A Stop needs at least one night" };
  const delta = input.nights - daysBetween(stop.arriveDate, stop.departDate);
  const next = stops[index + 1];
  const shift = input.mode === "shift" || !next;

  const moved = new Map<string, { arriveDate: string; departDate: string }>();
  moved.set(stop.id, { arriveDate: stop.arriveDate, departDate: addDays(stop.departDate, delta) });
  if (shift) {
    for (const later of stops.slice(index + 1)) {
      moved.set(later.id, {
        arriveDate: addDays(later.arriveDate, delta),
        departDate: addDays(later.departDate, delta),
      });
    }
  } else {
    const arriveDate = addDays(next.arriveDate, delta);
    if (arriveDate >= next.departDate) return { ok: false, error: "The next Stop would have no nights left" };
    moved.set(next.id, { arriveDate, departDate: next.departDate });
  }

  const late = stops
    .map((s) => ({ stop: s, departDate: moved.get(s.id)?.departDate ?? s.departDate }))
    .filter((m) => moved.has(m.stop.id) && m.departDate > input.trip.endDate)
    .at(-1);
  if (late) {
    const name = input.destinationNames?.get(late.stop.destinationId) ?? "A Stop";
    const fix =
      late.stop.id === stop.id ? "move the Trip end first" : "shorten a later Stop or move the Trip end";
    return {
      ok: false,
      error: `${name} would end on ${dayMonth(late.departDate)}, after the Trip ends on ${dayMonth(input.trip.endDate)}: ${fix}`,
    };
  }

  return followStops(input, moved);
}

type RouteParts = {
  stops: readonly RouteStop[];
  stays: readonly RouteStay[];
  legs: readonly RouteLeg[];
  options: readonly RouteLegOption[];
  segments: readonly RouteSegment[];
};

/** The changed Stops, with the Stays and Segments that aren't booked moved along. */
function followStops(
  input: RouteParts,
  moved: ReadonlyMap<string, { arriveDate: string; departDate: string }>,
): ResizeResult {
  const stops = sortStops(input.stops);
  const changedStops = stops
    .filter((s) => {
      const m = moved.get(s.id);
      return m && (m.arriveDate !== s.arriveDate || m.departDate !== s.departDate);
    })
    .map((s) => ({ id: s.id, ...moved.get(s.id)! }));

  const stays = input.stays.flatMap((stay) => {
    const before = stops.find((s) => s.id === stay.stopId);
    const after = moved.get(stay.stopId);
    if (!before || !after || stay.bookingStatus === "booked") return [];
    const arriveDelta = daysBetween(before.arriveDate, after.arriveDate);
    const departDelta = daysBetween(before.departDate, after.departDate);
    let { checkInDate, checkOutDate } = stay;
    if (arriveDelta === departDelta) {
      checkInDate = addDays(checkInDate, arriveDelta);
      checkOutDate = addDays(checkOutDate, departDelta);
    } else {
      if (checkInDate === before.arriveDate) checkInDate = after.arriveDate;
      if (checkOutDate === before.departDate) checkOutDate = after.departDate;
    }
    if (checkInDate === stay.checkInDate && checkOutDate === stay.checkOutDate) return [];
    if (checkInDate >= checkOutDate) return [];
    return [{ id: stay.id, checkInDate, checkOutDate }];
  });

  const segments = input.legs.flatMap((leg) => {
    const before = stops.find((s) => s.id === leg.fromStopId);
    const after = leg.fromStopId ? moved.get(leg.fromStopId) : undefined;
    if (!before || !after) return [];
    const legDelta = daysBetween(before.departDate, after.departDate);
    if (legDelta === 0) return [];
    const movable = new Set(
      input.options.filter((o) => o.legId === leg.id && o.bookingStatus !== "booked").map((o) => o.id),
    );
    return input.segments
      .filter((s) => movable.has(s.legOptionId))
      .map((s) => ({
        id: s.id,
        departDate: addDays(s.departDate, legDelta),
        arriveDate: addDays(s.arriveDate, legDelta),
      }));
  });

  return {
    ok: true,
    stops: changedStops,
    stays,
    segments,
  };
}

/**
 * Gives Stops the dates a booking asks for ("start the Kyoto Stop on 19 April"). Only the ends
 * given move. A neighbour gives way where it would overlap, and keeps its dates otherwise (nights
 * freed are left without a Stop). As in `resizeStop`, what isn't booked moves along, the Trip's
 * dates never change, and no Stop loses its last night: a change that needs either is refused.
 */
export function setStopDates(
  input: RouteParts & {
    trip: { startDate: string; endDate: string };
    destinationNames?: ReadonlyMap<string, string>;
    dates: readonly { id: string; arriveDate?: string; departDate?: string }[];
  },
): ResizeResult {
  const stops = sortStops(input.stops);
  const after = new Map(stops.map((s) => [s.id, { arriveDate: s.arriveDate, departDate: s.departDate }]));
  const given = new Set<string>();
  for (const { id, arriveDate, departDate } of input.dates) {
    const stop = after.get(id);
    if (!stop) return { ok: false, error: "No such Stop" };
    given.add(id);
    if (arriveDate) stop.arriveDate = arriveDate;
    if (departDate) stop.departDate = departDate;
  }
  stops.forEach((s, i) => {
    if (!given.has(s.id)) return;
    const { arriveDate, departDate } = after.get(s.id)!;
    const before = stops[i - 1];
    const next = stops[i + 1];
    // Only an end that was moved pushes a neighbour; an overlap from before is left alone.
    if (before && !given.has(before.id) && arriveDate < s.arriveDate) {
      const b = after.get(before.id)!;
      if (b.departDate > arriveDate) b.departDate = arriveDate;
    }
    if (next && !given.has(next.id) && departDate > s.departDate) {
      const n = after.get(next.id)!;
      if (n.arriveDate < departDate) n.arriveDate = departDate;
    }
  });
  for (const stop of stops) {
    const { arriveDate, departDate } = after.get(stop.id)!;
    if (arriveDate === stop.arriveDate && departDate === stop.departDate) continue;
    const name = input.destinationNames?.get(stop.destinationId) ?? "A Stop";
    if (arriveDate >= departDate) return { ok: false, error: `${name} would have no nights left` };
    if (arriveDate < input.trip.startDate)
      return {
        ok: false,
        error: `${name} would start on ${dayMonth(arriveDate)}, before the Trip starts on ${dayMonth(input.trip.startDate)}: move the Trip start first`,
      };
    if (departDate > input.trip.endDate)
      return {
        ok: false,
        error: `${name} would end on ${dayMonth(departDate)}, after the Trip ends on ${dayMonth(input.trip.endDate)}: move the Trip end first`,
      };
  }
  return followStops(input, after);
}
