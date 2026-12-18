import { addDays, daysBetween } from "./dates.ts";
import { type RouteStop, sortStops } from "./route.ts";

type StopDates = { arriveDate: string; departDate: string };

/**
 * Where the Day Plans (Visits, notes and day settings) of the given dates go when Stops move, so
 * they stay with their Stop. A date belongs to the Stop slept at that night. The arrival day is
 * the Travel Day and moves with the arrival; the other days move only when the whole Stop moves,
 * and stay put when it gets longer or shorter. Dates after a Stop's departure that no Stop covers
 * (the way Home, a gap) move with that departure. Returns only the dates that change.
 */
export function moveDays(
  before: readonly RouteStop[],
  after: ReadonlyMap<string, StopDates>,
  dates: Iterable<string>,
): Map<string, string> {
  const stops = sortStops(before);
  const delta = (stop: RouteStop, end: "arriveDate" | "departDate") => {
    const moved = after.get(stop.id);
    return moved ? daysBetween(stop[end], moved[end]) : 0;
  };
  const shiftOf = (date: string) => {
    const own = stops.find((s) => s.arriveDate <= date && date < s.departDate);
    if (own) {
      const arrive = delta(own, "arriveDate");
      if (date === own.arriveDate) return arrive;
      return arrive === delta(own, "departDate") ? arrive : 0;
    }
    const left = stops
      .filter((s) => s.departDate <= date)
      .sort((a, b) => a.departDate.localeCompare(b.departDate))
      .at(-1);
    return left ? delta(left, "departDate") : 0;
  };
  const moves = new Map<string, string>();
  for (const date of new Set(dates)) {
    const shift = shiftOf(date);
    if (shift !== 0) moves.set(date, addDays(date, shift));
  }
  return moves;
}
