import { addDays, dateRange, daysBetween, weekdayDate } from "./dates.ts";
import { distanceMeters, type LatLng } from "./hops.ts";
import type { RouteDayTrip, RouteEntry, RouteSegment, RouteStop, RouteTrip } from "./route.ts";

/** Day Plan entries that don't fit their day for the same reason, and what would fix them. */
export type EntryConflict = {
  date: string;
  /** In the day's order. A Destination of null is a note. */
  entries: { id: string; name: string; destinationId: string | null }[];
  /** The one Destination all of them belong to, or null. */
  destinationId: string | null;
  /** The day of a Stop at that Destination to move them to, or null when there is none. */
  moveTo: string | null;
  /**
   * The Stop's Destination it would be a Day Trip from: set when they share one Destination and the
   * route is somewhere else that day. `near` when that is a likely distance for a day.
   */
  dayTrip: { fromDestinationId: string; near: boolean } | null;
};

/** As far as a Day Trip usually goes, in a straight line. */
const DAY_TRIP_METERS = 150_000;
/** From this many Destinations on one day, they are one Conflict instead of one each. */
const MANY = 3;

/**
 * The entries on a day outside the Trip, and the Visits on a day the route isn't in their
 * Destination (as a Stop, a Day Trip or a Stopover), grouped by date and reason: one import that
 * put a dozen places on the wrong day is one Conflict, not a dozen. `reason` is stable, for a key.
 */
export function entryConflicts(input: {
  trip: RouteTrip;
  /** In route order. */
  stops: readonly RouteStop[];
  /** In the day's order. */
  entries: readonly RouteEntry[];
  dayTrips: readonly RouteDayTrip[];
  /** The Segments of the selected Leg Options on the route. */
  travelled: readonly RouteSegment[];
  destinationName: (id: string) => string;
  positions: ReadonlyMap<string, LatLng>;
}): (EntryConflict & { reason: string; title: string })[] {
  const { trip, stops, destinationName } = input;
  const stopsAt = (entry: Pick<RouteEntry, "destinationId" | "baseDestinationId">) => {
    const own = stops.filter((s) => s.destinationId === entry.destinationId);
    return own.length ? own : stops.filter((s) => s.destinationId === entry.baseDestinationId);
  };
  const covers = (s: RouteStop, date: string) => s.arriveDate <= date && date <= s.departDate;
  const fits = (e: RouteEntry) =>
    e.destinationId === null ||
    stops.some(
      (s) =>
        (s.destinationId === e.destinationId || s.destinationId === e.baseDestinationId) && covers(s, e.date),
    ) ||
    input.dayTrips.some((d) => d.date === e.date && d.destinationId === e.destinationId) ||
    input.travelled.some(
      (s) =>
        s.stopoverDestinationId === e.destinationId && (s.departDate === e.date || s.arriveDate === e.date),
    );

  const byDate = new Map<string, RouteEntry[]>();
  for (const entry of input.entries) byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);

  const out: (EntryConflict & { reason: string; title: string })[] = [];
  for (const [date, all] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    const outside =
      date < trip.startDate ? "before the Trip starts" : date > trip.endDate ? "after the Trip ends" : null;
    const wrong = outside ? all : all.filter((e) => !fits(e));
    if (wrong.length === 0) continue;
    const here = stops.filter((s) => covers(s, date));
    const groups = new Map<string, { entries: RouteEntry[]; why: string }>();
    const add = (reason: string, why: string, entry: RouteEntry) => {
      const group = groups.get(reason);
      if (group) group.entries.push(entry);
      else groups.set(reason, { entries: [entry], why });
    };

    const cities = new Set(wrong.map((e) => e.destinationId));
    for (const entry of wrong) {
      if (outside) {
        add("outside", outside, entry);
        continue;
      }
      const id = entry.destinationId!;
      if (here.length) {
        add(cities.size >= MANY ? "elsewhere" : id, `but ${whereabouts(here, destinationName)}`, entry);
        continue;
      }
      const own = stopsAt(entry);
      if (own.length === 0) add(id, `but you have no Stop in ${destinationName(id)}`, entry);
      else if (own.every((s) => s.arriveDate > date)) add("early", "before you reach", entry);
      else if (own.every((s) => s.departDate < date)) add("late", "after you leave", entry);
      else add(id, `but you're not in ${destinationName(id)} that day`, entry);
    }

    for (const [reason, { entries, why }] of groups) {
      const ids = new Set(entries.map((e) => e.destinationId));
      const shared = ids.size === 1 ? entries[0]!.destinationId : null;
      const from = here.at(-1)?.destinationId;
      const place = shared ? destinationName(shared) : "their city";
      out.push({
        reason,
        title: `${subject(entries, here.length > 0 ? shared : null, destinationName)} on ${weekdayDate(date)}, ${reason === "early" || reason === "late" ? `${why} ${place}` : why}`,
        date,
        entries: entries.map(({ id, name, destinationId }) => ({ id, name, destinationId })),
        destinationId: shared,
        moveTo: shared ? dayAt(stopsAt(entries[0]!), date, trip, byDate) : null,
        dayTrip:
          shared && from && !outside
            ? {
                fromDestinationId: from,
                near: isNear(input.positions.get(from), input.positions.get(shared)),
              }
            : null,
      });
    }
  }
  return out;
}

/** "Fushimi Inari is", "3 Kyoto Visits are", "2 Visits and 1 note are". */
function subject(entries: readonly RouteEntry[], city: string | null, name: (id: string) => string) {
  const [only] = entries;
  if (entries.length === 1) return `${only!.name}${city ? ` (${name(city)})` : ""} is`;
  const visits = entries.filter((e) => e.destinationId !== null).length;
  const notes = entries.length - visits;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [
    visits > 0 && count(visits, city ? `${name(city)} Visit` : "Visit"),
    notes > 0 && count(notes, "note"),
  ];
  return `${parts.filter(Boolean).join(" and ")} are`;
}

/** "you're in Osaka", or "you travel from Osaka to Kyoto" on the day of a Leg. */
function whereabouts(here: readonly RouteStop[], name: (id: string) => string) {
  const first = here[0]!.destinationId;
  const last = here.at(-1)!.destinationId;
  return first === last ? `you're in ${name(last)}` : `you travel from ${name(first)} to ${name(last)}`;
}

/** Where Visits would go: the emptiest full day of the nearest Stop, or its arrival day when it has none. */
function dayAt(
  stops: readonly RouteStop[],
  date: string,
  trip: RouteTrip,
  byDate: ReadonlyMap<string, readonly RouteEntry[]>,
): string | null {
  const away = (s: RouteStop) =>
    date < s.arriveDate ? daysBetween(date, s.arriveDate) : Math.max(0, daysBetween(s.departDate, date));
  const [stop] = [...stops].sort((a, b) => away(a) - away(b) || a.arriveDate.localeCompare(b.arriveDate));
  if (!stop) return null;
  const full = dateRange(addDays(stop.arriveDate, 1), addDays(stop.departDate, -1));
  const count = (d: string) => byDate.get(d)?.length ?? 0;
  const [best] = (full.length ? full : [stop.arriveDate])
    .filter((d) => d !== date && d >= trip.startDate && d <= trip.endDate)
    .sort((a, b) => count(a) - count(b) || a.localeCompare(b));
  return best ?? null;
}

const isNear = (a: LatLng | undefined, b: LatLng | undefined) =>
  !!a && !!b && distanceMeters(a, b) <= DAY_TRIP_METERS;
