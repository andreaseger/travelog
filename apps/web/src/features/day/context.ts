import type { LocalName } from "../../components/index.ts";
import type { Overview } from "../../data/trip.ts";
import { dayTripsOn } from "../dayTrips.ts";
import { destinationOf, stopOn } from "../TripFrame.tsx";
import { categoryLabels } from "../board/logic.ts";
import { tripClock } from "../tripClock.ts";
import { shortDate, type Entry } from "./plan.ts";

export type TripDay = Overview["days"][number];

/** What a Day screen needs to know about the Trip around one date. */
export type DayContext = {
  tripId: string;
  date: string;
  /** Today where the traveller is (see tripClock.ts). */
  today: string;
  /** The time zone the traveller is in, for the time of day (`nowMinutes`). */
  timeZone: string | undefined;
  overview: Overview;
  day: TripDay | undefined;
  /** Every date of the Trip, in order. */
  dates: string[];
  /** The Stop the date belongs to: on a Travel Day the one asked for, else the arriving one. */
  stop: Overview["stops"][number] | undefined;
  /** 1-based Stop number, for line colours; 1 on a day at Home. */
  stopNumber: number;
  destination: Overview["destinations"][number] | undefined;
  /** The Days of that Stop (or the Home days around the date), for the scope row and move sheet. */
  stopDays: TripDay[];
  stopNumberOf: (stopId: string) => number;
  /** The Idea's local name with its Destination's language tag. */
  localOf: (entry: Pick<Entry, "idea">) => LocalName | undefined;
  langOf: (destinationId: string) => string | undefined;
  /** "Day 21 · Fri 18 Dec". */
  dayName: (date: string) => string;
  /** The Destinations whose Ideas can go on this day: the Stop's own, its Day Trips and the day's. */
  destinationIds: string[];
};

/** Today if it is part of the Trip, else its first or last day. */
export function tripToday(overview: Overview): string {
  const today = tripClock(overview).date;
  const { startDate, endDate } = overview.trip;
  return today < startDate ? startDate : today > endDate ? endDate : today;
}

/**
 * `stopId` picks the Stop on a Travel Day, which belongs to two; without it (or when it doesn't
 * have the date) the arriving one counts.
 */
export function dayContext(tripId: string, date: string, overview: Overview, stopId?: string): DayContext {
  const days = overview.days;
  const day = days.find((d) => d.date === date);
  const chosen = overview.stops.find((s) => s.id === stopId);
  const stop =
    chosen && chosen.arriveDate <= date && date <= chosen.departDate ? chosen : stopOn(overview, date);
  const destination = stop && destinationOf(overview, stop.destinationId);
  const stopDays = stop
    ? days.filter((d) => d.date >= stop.arriveDate && d.date <= stop.departDate)
    : homeRun(days, date);
  const langOf = (destinationId: string) => destinationOf(overview, destinationId)?.lang ?? undefined;
  const clock = tripClock(overview);
  return {
    tripId,
    date,
    today: clock.date,
    timeZone: clock.timeZone,
    overview,
    day,
    dates: days.map((d) => d.date),
    stop,
    stopNumber: stop?.number ?? 1,
    destination,
    stopDays,
    stopNumberOf: (stopId) => overview.stops.find((s) => s.id === stopId)?.number ?? stop?.number ?? 1,
    langOf,
    localOf: ({ idea }) => {
      if (!idea?.localName) return undefined;
      return { text: idea.localName, lang: langOf(idea.destinationId) ?? "und" };
    },
    dayName: (d) => {
      const n = days.find((x) => x.date === d)?.dayNumber;
      return n ? `Day ${n} · ${shortDate(d)}` : shortDate(d);
    },
    destinationIds: [
      ...new Set([
        ...(destination ? [destination.id] : []),
        ...overview.destinations
          .filter((d) => destination && d.baseDestinationId === destination.id)
          .map((d) => d.id),
        ...dayTripsOn(overview, date).map((t) => t.destination.id),
      ]),
    ],
  };
}

/** The days at Home around a date outside every Stop (before the first or after the last). */
function homeRun(days: readonly TripDay[], date: string): TripDay[] {
  const index = days.findIndex((d) => d.date === date);
  if (index < 0) return [];
  let first = index;
  let last = index;
  while (first > 0 && days[first - 1]!.isHome) first--;
  while (last < days.length - 1 && days[last + 1]!.isHome) last++;
  return days.slice(first, last + 1);
}

export const categoryLabel = (category: string) =>
  (categoryLabels as Record<string, string>)[category] ?? category;
