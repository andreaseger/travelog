import { addDays, dayMonth, daysBetween } from "./dates.ts";
import type { RouteLegOption, RouteSegment, RouteStay, RouteStop, RouteTrip } from "./route.ts";

export type MoveTripResult =
  | {
      ok: true;
      startDate: string;
      endDate: string;
      /** How many days everything moves (negative: earlier). */
      days: number;
      stops: { id: string; arriveDate: string; departDate: string }[];
      stays: { id: string; checkInDate: string; checkOutDate: string }[];
      segments: { id: string; departDate: string; arriveDate: string }[];
    }
  | { ok: false; error: string };

/**
 * Moves the Trip's start and everything in it by the same number of days: Stops, and Stays and
 * Segments that are not booked. Booked ones keep their dates, as when a Stop is resized, and show
 * up as Conflicts to check with the booking. The end moves along, keeping the Trip's length, unless
 * a new end is given; Stops that would then end after it are refused.
 */
export function moveTrip(input: {
  trip: RouteTrip;
  stops: readonly RouteStop[];
  stays: readonly RouteStay[];
  options: readonly RouteLegOption[];
  segments: readonly RouteSegment[];
  startDate: string;
  endDate?: string;
  destinationNames?: ReadonlyMap<string, string>;
}): MoveTripResult {
  const days = daysBetween(input.trip.startDate, input.startDate);
  const endDate = input.endDate ?? addDays(input.trip.endDate, days);
  if (endDate < input.startDate) return { ok: false, error: "The Trip can't end before it starts" };

  const stops = input.stops.map((s) => ({
    id: s.id,
    destinationId: s.destinationId,
    arriveDate: addDays(s.arriveDate, days),
    departDate: addDays(s.departDate, days),
  }));
  const late = stops
    .filter((s) => s.departDate > endDate)
    .sort((a, b) => a.departDate.localeCompare(b.departDate))
    .at(-1);
  if (late) {
    const name = input.destinationNames?.get(late.destinationId) ?? "A Stop";
    return {
      ok: false,
      error: `${name} would end on ${dayMonth(late.departDate)}, after the Trip ends on ${dayMonth(endDate)}: pick a later end or shorten the Stops first`,
    };
  }
  if (days === 0)
    return { ok: true, startDate: input.startDate, endDate, days, stops: [], stays: [], segments: [] };

  const booked = new Set(input.options.filter((o) => o.bookingStatus === "booked").map((o) => o.id));
  return {
    ok: true,
    startDate: input.startDate,
    endDate,
    days,
    stops: stops.map(({ id, arriveDate, departDate }) => ({ id, arriveDate, departDate })),
    stays: input.stays
      .filter((s) => s.bookingStatus !== "booked")
      .map((s) => ({
        id: s.id,
        checkInDate: addDays(s.checkInDate, days),
        checkOutDate: addDays(s.checkOutDate, days),
      })),
    segments: input.segments
      .filter((s) => !booked.has(s.legOptionId))
      .map((s) => ({
        id: s.id,
        departDate: addDays(s.departDate, days),
        arriveDate: addDays(s.arriveDate, days),
      })),
  };
}

/** Every date `days` later (or earlier), for the Day Plans that move with the whole Trip. */
export function shiftDates(dates: Iterable<string>, days: number): Map<string, string> {
  const moves = new Map<string, string>();
  if (days === 0) return moves;
  for (const date of new Set(dates)) moves.set(date, addDays(date, days));
  return moves;
}
