import type { IdeaCategory, LocalName } from "../../components/index.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { useScriptFonts } from "../../design/fonts.ts";
import { destinationOf, stopOn, todayIso } from "../TripFrame.tsx";
import { shortDate, type Entry } from "./plan.ts";

export type TripDay = Overview["days"][number];

/** What a Day screen needs to know about the Trip around one date. */
export type DayContext = {
  tripId: string;
  date: string;
  today: string;
  overview: Overview;
  day: TripDay | undefined;
  /** Every date of the Trip, in order. */
  dates: string[];
  /** The Stop the date belongs to (the arriving one on a Travel Day). */
  stop: Overview["stops"][number] | undefined;
  /** 1-based Stop number, for line colours; 1 on a day at Home. */
  stopNumber: number;
  destination: Overview["destinations"][number] | undefined;
  /** The Days of that Stop (or the Home days around the date), for the day strip and move sheet. */
  stopDays: TripDay[];
  stopNumberOf: (stopId: string) => number;
  /** The Idea's local name with its Destination's language tag. */
  localOf: (entry: Pick<Entry, "idea">) => LocalName | undefined;
  langOf: (destinationId: string) => string | undefined;
  /** "Day 21 · Fri 18 Dec". */
  dayName: (date: string) => string;
  /** The Destinations whose Ideas can go on this day: the Stop's own and its Day Trips. */
  destinationIds: string[];
};

/** Today if it is part of the Trip, else its first or last day. */
export function tripToday(overview: Overview): string {
  const today = todayIso();
  const { startDate, endDate } = overview.trip;
  return today < startDate ? startDate : today > endDate ? endDate : today;
}

export function dayContext(tripId: string, date: string, overview: Overview): DayContext {
  const days = overview.days;
  const day = days.find((d) => d.date === date);
  const stop = stopOn(overview, date);
  const destination = stop && destinationOf(overview, stop.destinationId);
  const stopDays = stop
    ? days.filter((d) => d.date >= stop.arriveDate && d.date <= stop.departDate)
    : homeRun(days, date);
  const langOf = (destinationId: string) => destinationOf(overview, destinationId)?.lang ?? undefined;
  return {
    tripId,
    date,
    today: todayIso(),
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
    destinationIds: destination
      ? [
          destination.id,
          ...overview.destinations.filter((d) => d.baseDestinationId === destination.id).map((d) => d.id),
        ]
      : [],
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

/** Loads the Noto faces for the local scripts of the Trip's Destinations. */
export function useTripScriptFonts(overview: Overview) {
  const scripts = new Set<"ja" | "ko" | "zh-Hans">();
  for (const d of overview.destinations) {
    const base = d.lang?.split("-")[0];
    if (base === "ja" || base === "ko") scripts.add(base);
    if (base === "zh") scripts.add("zh-Hans");
  }
  useScriptFonts([...scripts]);
}

export function useDayContext(tripId: string, date: string): DayContext | undefined {
  const overview = useOverview(tripId).data;
  return overview && dayContext(tripId, date, overview);
}

const categoryLabels: Record<IdeaCategory, string> = {
  food: "Food",
  cafe: "Café",
  bar: "Bar",
  temple: "Temple",
  museum: "Museum",
  park: "Park",
  hike: "Hike",
  diving: "Diving",
  beach: "Beach",
  viewpoint: "Viewpoint",
  shopping: "Shopping",
  activity: "Activity",
  photoSpot: "Photo spot",
  stay: "Stay",
};

export const categoryLabel = (category: string) => categoryLabels[category as IdeaCategory] ?? category;
