import { addDays, daysBetween } from "./dates.ts";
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
      tripEndDate: string;
      stops: { id: string; arriveDate: string; departDate: string }[];
      stays: { id: string; checkInDate: string; checkOutDate: string }[];
      segments: { id: string; departDate: string; arriveDate: string }[];
    }
  | { ok: false; error: string };

/**
 * Changes a Stop's number of nights. Stays and Leg Options that are not booked move along with
 * their Stops; booked ones never move, and whatever no longer fits shows up as a Conflict. The
 * last Stop has no next Stop to absorb the change, so both modes move the Trip's end.
 */
export function resizeStop(input: {
  trip: { endDate: string };
  stops: readonly RouteStop[];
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
    tripEndDate: shift ? addDays(input.trip.endDate, delta) : input.trip.endDate,
    stops: changedStops,
    stays,
    segments,
  };
}
