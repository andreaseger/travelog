import { addDays, dateRange, daysBetween, weekdayDate } from "./dates.ts";
import {
  type Area,
  CITY_KM,
  isInCity,
  isOnTheWay,
  isWithinReach,
  kmBetween,
  type Located,
  type NearDestination,
  positionOf,
  stopsAround,
} from "./nearness.ts";
import type { RouteEntry, RouteSegment, RouteStop, RouteTrip } from "./route.ts";

/** Day Plan entries that don't fit their day for the same reason, and what would fix them. */
export type EntryConflict = {
  date: string;
  /** In the day's order. `stopIds` are the Stops a Visit is in or near; a note goes anywhere. */
  entries: { id: string; name: string; kind: "visit" | "note"; area: string | null; stopIds: string[] }[];
  /** The one area all of them are in, or null. */
  area: string | null;
  /** The day of a Stop near them to move them to, or null when there is none. */
  moveTo: { date: string; stopId: string } | null;
  /**
   * The Destination it would be a Day Trip from: set when they share one area and the route is
   * somewhere else that day. `likely` when that is a distance some days do go.
   */
  dayTrip: { fromDestinationId: string; likely: boolean } | null;
};

/** Beyond the reach, but not unheard of for a day. */
const LIKELY_KM = 300;
/** From this many areas on one day, they are one Conflict instead of one each. */
const MANY = 3;

/**
 * The entries on a day outside the Trip, and the Visits too far from where the route is that day:
 * beyond the reach of the day's Stops, not on the way between them, not at a Stopover set on the Leg,
 * and not accepted as a Day Trip.
 * One without a location is only wrong when it is kept with a Destination you aren't at. They are
 * grouped by date and reason: one import that put a dozen places on the wrong day is one Conflict,
 * not a dozen. `reason` is stable, for a key.
 */
export function entryConflicts(input: {
  trip: RouteTrip;
  /** In route order. */
  stops: readonly RouteStop[];
  /** In the day's order. */
  entries: readonly RouteEntry[];
  /** The Segments of the selected Leg Options on the route. */
  travelled: readonly RouteSegment[];
  /** The Stopovers set on a Leg, with the day the Leg leaves and the one it arrives. */
  stopovers?: readonly (Located & { fromDate: string; toDate: string })[];
  destinations: ReadonlyMap<string, NearDestination>;
}): (EntryConflict & { reason: string; title: string })[] {
  const { trip, stops, destinations } = input;
  const destinationOf = (s: RouteStop) => destinations.get(s.destinationId);
  const nameOf = (s: RouteStop) => destinationOf(s)?.name ?? "?";
  const covers = (s: RouteStop, date: string) => s.arriveDate <= date && date <= s.departDate;
  /** The Stops a Visit is planned from: those it is in or kept with, else those within reach. */
  const stopsAt = (e: RouteEntry) => {
    const own = stops.filter((s) => destinationOf(s) && isInCity(e, destinationOf(s)!));
    return own.length ? own : stops.filter((s) => destinationOf(s) && isWithinReach(e, destinationOf(s)!));
  };

  const fits = (e: RouteEntry) => {
    if (e.kind === "note" || stops.length === 0) return true;
    const located = positionOf(e) !== null;
    if (!located && e.destinationId === null) return true;
    const around = stopsAround(stops, e.date);
    if (around.some((s) => s.destinationId === e.dayTripFromId)) return true;
    const stopovers = input.travelled
      .filter((s) => s.departDate === e.date || s.arriveDate === e.date)
      .flatMap((s) => (s.stopoverDestinationId ? [s.stopoverDestinationId] : []));
    const places = [...around.map((s) => s.destinationId), ...stopovers].flatMap(
      (id) => destinations.get(id) ?? [],
    );
    if (places.some((d) => d.id === e.destinationId)) return true;
    if (!located) return false;
    // A city without a location can't be far from anything.
    if (places.some((d) => !positionOf(d))) return true;
    if (places.some((d) => isWithinReach(e, d))) return true;
    const via = (input.stopovers ?? []).filter((s) => s.fromDate <= e.date && e.date <= s.toDate);
    if (via.some((s) => (kmBetween(e, s) ?? Infinity) <= CITY_KM)) return true;
    const [from, to] = [around[0], around.at(-1)].map((s) => s && destinationOf(s));
    return !!from && !!to && isOnTheWay(e, from, to);
  };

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

    const areas = new Set(wrong.map((e) => e.area?.key));
    for (const entry of wrong) {
      if (outside) {
        add("outside", outside, entry);
        continue;
      }
      // Every wrong Visit has a location or a pin, and so an area.
      const { key, name } = entry.area!;
      if (here.length) {
        const many = areas.size >= MANY;
        add(
          many ? "elsewhere" : key,
          `but ${whereabouts(here, nameOf, many ? null : away(entry, here))}`,
          entry,
        );
        continue;
      }
      const own = stopsAt(entry);
      if (own.length === 0) add(key, `but you have no Stop near ${name}`, entry);
      else if (own.every((s) => s.arriveDate > date)) add("early", "before you reach", entry);
      else if (own.every((s) => s.departDate < date)) add("late", "after you leave", entry);
      else add(key, `but you're not near ${name} that day`, entry);
    }

    for (const [reason, { entries, why }] of groups) {
      const shared = new Set(entries.map((e) => e.area?.key)).size === 1 ? (entries[0]!.area ?? null) : null;
      const from = here.at(-1) && destinationOf(here.at(-1)!);
      const stopNames = new Set(entries.flatMap((e) => stopsAt(e).slice(0, 1).map(nameOf)));
      const place = stopNames.size === 1 ? [...stopNames][0] : "their city";
      const km = from && shared ? kmBetween(from, shared) : null;
      out.push({
        reason,
        title: `${subject(entries, here.length > 0 ? shared : null)} on ${weekdayDate(date)}, ${reason === "early" || reason === "late" ? `${why} ${place}` : why}`,
        date,
        entries: entries.map((e) => ({
          id: e.id,
          name: e.name,
          kind: e.kind,
          area: e.area?.name ?? null,
          stopIds: e.kind === "note" ? [] : stopsAt(e).map((s) => s.id),
        })),
        area: shared?.name ?? null,
        moveTo: shared ? dayAt(stopsAt(entries[0]!), date, trip, byDate) : null,
        dayTrip:
          shared && from && !outside
            ? { fromDestinationId: from.id, likely: km !== null && km <= Math.max(LIKELY_KM, from.reachKm) }
            : null,
      });
    }
  }
  return out;

  /** Kilometres from the day's one Stop. */
  function away(entry: RouteEntry, here: readonly RouteStop[]) {
    const destination = new Set(here.map((s) => s.destinationId)).size === 1 && destinationOf(here[0]!);
    return destination ? kmBetween(entry.area, destination) : null;
  }
}

/** "Fushimi Inari is", "3 Kyoto Visits are", "2 Visits and 1 note are". */
function subject(entries: readonly RouteEntry[], area: Area | null) {
  const [only] = entries;
  if (entries.length === 1)
    return `${only!.name}${area && area.name !== only!.name ? ` (${area.name})` : ""} is`;
  const visits = entries.filter((e) => e.kind === "visit").length;
  const notes = entries.length - visits;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [
    visits > 0 && count(visits, area ? `${area.name} Visit` : "Visit"),
    notes > 0 && count(notes, "note"),
  ];
  return `${parts.filter(Boolean).join(" and ")} are`;
}

/** "you're in Osaka, 280 km away", or "you travel from Osaka to Kyoto" on the day of a Leg. */
function whereabouts(here: readonly RouteStop[], name: (stop: RouteStop) => string, km: number | null) {
  const [first, last] = [here[0]!, here.at(-1)!];
  return first.destinationId === last.destinationId
    ? `you're in ${name(last)}${km === null ? "" : `, ${Math.round(km)} km away`}`
    : `you travel from ${name(first)} to ${name(last)}`;
}

/** Where Visits would go: the emptiest full day of the nearest Stop, or its arrival day when it has none. */
function dayAt(
  stops: readonly RouteStop[],
  date: string,
  trip: RouteTrip,
  byDate: ReadonlyMap<string, readonly RouteEntry[]>,
): EntryConflict["moveTo"] {
  const away = (s: RouteStop) =>
    date < s.arriveDate ? daysBetween(date, s.arriveDate) : Math.max(0, daysBetween(s.departDate, date));
  const [stop] = [...stops].sort((a, b) => away(a) - away(b) || a.arriveDate.localeCompare(b.arriveDate));
  if (!stop) return null;
  const full = dateRange(addDays(stop.arriveDate, 1), addDays(stop.departDate, -1));
  const count = (d: string) => byDate.get(d)?.length ?? 0;
  const [best] = (full.length ? full : [stop.arriveDate])
    .filter((d) => d !== date && d >= trip.startDate && d <= trip.endDate)
    .sort((a, b) => count(a) - count(b) || a.localeCompare(b));
  return best ? { date: best, stopId: stop.id } : null;
}
