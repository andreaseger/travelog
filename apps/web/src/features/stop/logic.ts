import type { Overview } from "../../data/trip.ts";

type StopDates = { id: string; destinationId: string; arriveDate: string; departDate: string };
type Planned = { visits: readonly { date: string }[] };

const has = (stop: Pick<StopDates, "arriveDate" | "departDate">, date: string) =>
  stop.arriveDate <= date && date <= stop.departDate;

const ordinals = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
] as const;
const ordinal = (n: number) => ordinals[n - 1] ?? `${n}th`;

/** "second of 2 Stops here", or null when it is the only one at its Destination. */
export function whichStop(stops: readonly StopDates[], stop: StopDates): string | null {
  const here = stops.filter((s) => s.destinationId === stop.destinationId);
  if (here.length < 2) return null;
  return `${ordinal(here.findIndex((s) => s.id === stop.id) + 1)} of ${here.length} Stops here`;
}

export type IdeaGroups<T> = {
  /** Without a Visit anywhere. */
  open: T[];
  /** With a Visit on one of the days shown. */
  planned: T[];
  /** Planned only on other days, by the Stop at the same Destination that has them. */
  elsewhere: { label: string; ideas: T[] }[];
};

/**
 * Sorts a Destination's Ideas for one of its Stops, whose `days` these are. The Ideas are shared
 * by every Stop there, so one planned on another Stop is neither open nor on this Stop's days: it
 * goes with the first of the `others` that has it, or else under "other days".
 */
export function groupIdeas<T extends Planned>(
  ideas: readonly T[],
  days: ReadonlySet<string>,
  stops: readonly StopDates[] = [],
): IdeaGroups<T> {
  const open: T[] = [];
  const planned: T[] = [];
  const byStop = new Map<number, T[]>();
  const otherDays: T[] = [];
  for (const idea of ideas) {
    if (!idea.visits.length) open.push(idea);
    else if (idea.visits.some((v) => days.has(v.date))) planned.push(idea);
    else {
      const at = stops.findIndex((s) => idea.visits.some((v) => has(s, v.date)));
      if (at < 0) otherDays.push(idea);
      else byStop.set(at, [...(byStop.get(at) ?? []), idea]);
    }
  }
  const elsewhere = [...byStop]
    .sort(([a], [b]) => a - b)
    .map(([at, list]) => ({ label: `Planned on your ${ordinal(at + 1)} Stop here`, ideas: list }));
  if (otherDays.length) elsewhere.push({ label: "Planned on other days", ideas: otherDays });
  return { open, planned, elsewhere };
}

type Badge = { entryId: string; date: string; position: number };

/** A day's Visits of these Ideas, in the Day Plan's order. */
export function visitsOn<V extends Badge, T extends { visits: readonly V[] }>(
  ideas: readonly T[],
  date: string,
) {
  return ideas
    .flatMap((idea) => idea.visits.filter((v) => v.date === date).map((visit) => ({ idea, visit })))
    .sort((a, b) => a.visit.position - b.visit.position);
}

/**
 * The Destinations without a Stop of their own that this Stop plans for: Day Trips based at its
 * Destination and Stopovers of the Leg that leaves it.
 */
export function sideDestinations(
  overview: Pick<Overview, "destinations" | "stops" | "legs">,
  stop: Pick<StopDates, "id" | "destinationId">,
): Overview["destinations"] {
  const stopovers = new Set(
    overview.legs
      .filter((leg) => leg.fromStopId === stop.id)
      .flatMap((leg) => leg.selected?.segments.map((s) => s.stopoverDestinationId) ?? []),
  );
  const withStop = new Set(overview.stops.map((s) => s.destinationId));
  return overview.destinations.filter(
    (d) => !withStop.has(d.id) && (d.baseDestinationId === stop.destinationId || stopovers.has(d.id)),
  );
}

/** The scope a Stop opens in: today while you are there, else all of it. */
export function openScope(stop: Pick<StopDates, "arriveDate" | "departDate">, today: string) {
  return has(stop, today) ? { day: today } : {};
}

/**
 * Which of a Destination's Stops to open when only the Destination is known: the one under way,
 * else the next to come, else the last.
 */
export function stopAt<S extends StopDates>(
  stops: readonly S[],
  destinationId: string,
  today: string,
): S | undefined {
  const here = stops.filter((s) => s.destinationId === destinationId);
  return here.find((s) => today <= s.departDate) ?? here.at(-1);
}
