// Changing a Trip's dates: what the picked range and "Move everything with it" send to the server.
import { addDays, daysBetween } from "@travelog/domain/rules";
import type { DateRange } from "./dateRange.ts";

export type TripDates = { startDate: string; endDate: string };

export type TripDatesPlan =
  | {
      ok: true;
      patch: TripDates & { moveEverything?: true };
      /** Days everything in the Trip moves; 0 when the Stops stay where they are. */
      days: number;
    }
  | { ok: false; error: string };

/**
 * The new dates. A new start with `moveEverything` moves the whole Trip by as many days, and the end
 * along with it (keeping its length) until another end is picked. Without it, or with the same
 * start, the Stops stay where they are and an end that isn't picked stays too.
 */
export function planTripDates(trip: TripDates, range: DateRange, moveEverything: boolean): TripDatesPlan {
  if (!range.start) return { ok: false, error: "Pick the day you leave home on the calendar." };
  const shift = daysBetween(trip.startDate, range.start);
  const days = moveEverything ? shift : 0;
  const endDate = range.end ?? addDays(trip.endDate, days);
  if (endDate < range.start) return { ok: false, error: "Pick the day you're back home on the calendar." };
  const patch = { startDate: range.start, endDate };
  return { ok: true, patch: days !== 0 ? { ...patch, moveEverything: true } : patch, days };
}

/** Whether the plan changes anything. */
export const changesDates = (trip: TripDates, plan: TripDatesPlan) =>
  !plan.ok || plan.patch.startDate !== trip.startDate || plan.patch.endDate !== trip.endDate;
