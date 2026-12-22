import { addDays, dateRuns, dateSpan, longDayMonth, weekdayDate, zonedToUtc } from "./dates.ts";
import { type EntryConflict, entryConflicts } from "./entryconflicts.ts";
import type { LatLng } from "./hops.ts";
import { bookingModeWords, legOptionModes } from "./modes.ts";
import {
  type RouteDayTrip,
  nightsOf,
  onRoute,
  type RouteEntry,
  type RouteLeg,
  type RouteLegOption,
  type RouteSegment,
  type RouteStay,
  type RouteStop,
  type RouteTrip,
  routePairs,
  selectedSegmentsByLeg,
  sortStops,
} from "./route.ts";

export type GeneratedTodo = {
  /** Stable across requests, so a client can track or dismiss the same item. */
  key: string;
  kind: "gap" | "conflict";
  title: string;
  /** What it is about; a "day" is a date, for the Day Plan entries that don't fit it. */
  link: { type: "stop" | "stay" | "leg" | "segment" | "day"; id: string };
  /** The entries of a "day" Conflict and what would fix it. */
  conflict?: EntryConflict;
};

/**
 * The To-dos the route generates: gaps (no Stay, nights without a Stop or a bed, Stops that
 * overlap, no Leg, a Leg not chosen or not booked, a Leg whose Stops are no longer next to each
 * other) and Conflicts (Stays, booked Legs and Day Plan entries that no longer match the route).
 * They disappear as soon as the gap is fixed, because they are computed, never stored.
 */
export function generateTodos(input: {
  trip: RouteTrip & { homeName: string };
  stops: readonly RouteStop[];
  destinationNames: ReadonlyMap<string, string>;
  stays: readonly RouteStay[];
  legs: readonly RouteLeg[];
  options: readonly RouteLegOption[];
  segments: readonly RouteSegment[];
  /** Day Plan entries; left out, they aren't checked. */
  entries?: readonly RouteEntry[];
  dayTrips?: readonly RouteDayTrip[];
  /** Where the Destinations are, to tell a likely Day Trip from a far one. */
  positions?: ReadonlyMap<string, LatLng>;
}): GeneratedTodo[] {
  const { trip } = input;
  const stops = sortStops(input.stops);
  const destinationName = (id: string) => input.destinationNames.get(id) ?? "?";
  const nameOf = (stopId: string | null) =>
    stopId === null
      ? trip.homeName
      : destinationName(stops.find((s) => s.id === stopId)?.destinationId ?? "");
  const isOnRoute = onRoute(stops);
  const segmentsByLeg = selectedSegmentsByLeg(input.legs, input.segments);
  const travelled = input.legs.filter(isOnRoute).flatMap((l) => segmentsByLeg.get(l.id) ?? []);
  const optionById = new Map(input.options.map((o) => [o.id, o]));
  const todos: GeneratedTodo[] = [];

  // Nights spent on an overnight Segment need no bed.
  const nightsOnBoard = new Set<string>();
  for (const s of travelled) {
    for (let d = s.departDate; d < s.arriveDate; d = addDays(d, 1)) nightsOnBoard.add(d);
  }

  // Every night of the Trip is spent at a Stop or on board.
  if (stops.length > 0) {
    let run: string[] = [];
    const flush = () => {
      const first = run[0];
      const last = run.at(-1);
      if (!first || !last) return;
      const before = stops.findLast((s) => s.departDate <= first) ?? null;
      const after = stops.find((s) => s.arriveDate > last) ?? null;
      todos.push({
        key: `night-gap:${first}`,
        kind: "gap",
        title: `No Stop for ${plural(run.length, "night")} between ${nameOf(before?.id ?? null)} and ${nameOf(after?.id ?? null)} (${dateRuns(run)})`,
        link: stopLink((after ?? before)!),
      });
      run = [];
    };
    for (let night = trip.startDate; night < trip.endDate; night = addDays(night, 1)) {
      const covered =
        nightsOnBoard.has(night) || stops.some((s) => s.arriveDate <= night && night < s.departDate);
      if (covered) flush();
      else run.push(night);
    }
    flush();
  }

  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (b.arriveDate < a.departDate) {
      todos.push({
        key: `stop-overlap:${a.id}:${b.id}`,
        kind: "gap",
        title: `The Stops in ${nameOf(a.id)} (${dateSpan(a.arriveDate, a.departDate)}) and ${nameOf(b.id)} (${dateSpan(b.arriveDate, b.departDate)}) overlap`,
        link: stopLink(b),
      });
    }
  }

  for (const stop of stops) {
    const name = nameOf(stop.id);
    const stays = input.stays.filter((s) => s.stopId === stop.id && s.bookingStatus !== "cancelled");
    const nights = nightsOf(stop);
    if (nights.length > 0 && stays.length === 0) {
      todos.push({
        key: `stop-no-stay:${stop.id}`,
        kind: "gap",
        title: `Find a Stay in ${name}`,
        link: stopLink(stop),
      });
    } else if (stays.length > 0) {
      const uncovered = nights.filter(
        (n) => !nightsOnBoard.has(n) && !stays.some((s) => s.checkInDate <= n && n < s.checkOutDate),
      );
      if (uncovered.length > 0) {
        todos.push({
          key: `stay-gap:${stop.id}`,
          kind: "gap",
          title: `No Stay for ${plural(uncovered.length, "night")} in ${name} (${dateRuns(uncovered)})`,
          link: stopLink(stop),
        });
      }
    }
    // A booked Stay never moves with its Stop, and one not booked stays put when moving it would
    // leave it without a night.
    for (const stay of stays) {
      if (stay.checkInDate < stop.arriveDate || stay.checkOutDate > stop.departDate) {
        todos.push({
          key: `stay-dates:${stay.id}`,
          kind: "conflict",
          title: stayTitle(stay, stop, name),
          link: { type: "stay", id: stay.id },
        });
      }
    }
  }

  // The server adds a Leg for every pair of neighbours, so a pair is only without one after the
  // user deleted it.
  for (const [from, to] of routePairs(stops)) {
    if (!input.legs.some((l) => l.fromStopId === from && l.toStopId === to)) {
      todos.push({
        key: `no-leg:${from ?? "home"}:${to ?? "home"}`,
        kind: "gap",
        title: `Add a Leg from ${nameOf(from)} to ${nameOf(to)}`,
        link: { type: "stop", id: (from ?? to)! },
      });
    }
  }

  for (const leg of input.legs) {
    const route = `${nameOf(leg.fromStopId)} → ${nameOf(leg.toStopId)}`;
    const selected = leg.selectedOptionId ? optionById.get(leg.selectedOptionId) : undefined;
    if (!isOnRoute(leg)) {
      const booked = input.options.some((o) => o.legId === leg.id && o.bookingStatus === "booked");
      todos.push({
        key: `leg-off-route:${leg.id}`,
        kind: booked ? "conflict" : "gap",
        title: booked
          ? `${route} is booked, but these Stops are no longer next to each other on the route`
          : `Change or delete the Leg ${route}: these Stops are no longer next to each other on the route`,
        link: legLink(leg),
      });
      continue;
    }
    if (!selected) {
      todos.push({
        key: `leg-unselected:${leg.id}`,
        kind: "gap",
        title: `Choose how to travel ${route}`,
        link: legLink(leg),
      });
      continue;
    }
    const segs = segmentsByLeg.get(leg.id) ?? [];
    if (selected.bookingStatus !== "booked" && selected.bookingStatus !== "noBooking") {
      const what = bookingModeWords(
        legOptionModes({
          mode: selected.mode ?? null,
          segments: segs.flatMap(({ mode }) => (mode ? [{ mode }] : [])),
        }),
      );
      todos.push({
        key: `leg-unbooked:${leg.id}`,
        kind: "gap",
        title: what ? `Book the ${what} ${route}` : `Book ${route}`,
        link: legLink(leg),
      });
    }
    const first = segs[0];
    const fromStop = stops.find((s) => s.id === leg.fromStopId);
    const expected = leg.fromStopId === null ? trip.startDate : fromStop?.departDate;
    if (selected.bookingStatus === "booked" && first && expected && first.departDate !== expected) {
      todos.push({
        key: `leg-date:${leg.id}`,
        kind: "conflict",
        title: `${route} is booked for ${weekdayDate(first.departDate)}, but ${leg.fromStopId === null ? "the Trip starts" : `the Stop in ${nameOf(leg.fromStopId)} ends`} on ${weekdayDate(expected)}`,
        link: legLink(leg),
      });
    }
    for (let i = 0; i + 1 < segs.length; i++) {
      const a = segs[i]!;
      const b = segs[i + 1]!;
      if (
        zonedToUtc(a.arriveDate, a.arriveTime, a.arriveTz) >
        zonedToUtc(b.departDate, b.departTime, b.departTz)
      ) {
        todos.push({
          key: `segment-overlap:${b.id}`,
          kind: "conflict",
          title: `${a.fromName} → ${a.toName} arrives after ${b.fromName} → ${b.toName} departs`,
          link: { type: "segment", id: b.id },
        });
      }
    }
  }

  // Entries are never deleted when the route changes; those left on a day that no longer fits them
  // are Conflicts, one per day and reason.
  const conflicts = entryConflicts({
    trip,
    stops,
    entries: input.entries ?? [],
    dayTrips: input.dayTrips ?? [],
    travelled,
    destinationName,
    positions: input.positions ?? new Map(),
  });
  for (const { reason, title, ...conflict } of conflicts) {
    todos.push({
      key: `entry-date:${conflict.date}:${reason}`,
      kind: "conflict",
      title,
      link: { type: "day", id: conflict.date },
      conflict,
    });
  }
  return todos;
}

/** "Gion Inn is booked from 19 April, but the Stop in Kyoto starts on 20 April" */
function stayTitle(stay: RouteStay, stop: RouteStop, stopName: string) {
  const verb = stay.bookingStatus === "booked" ? "booked" : "planned";
  const early = stay.checkInDate < stop.arriveDate;
  const late = stay.checkOutDate > stop.departDate;
  // Both ends stick out, or the Stay and the Stop share no night: say both spans.
  const apart = stay.checkOutDate <= stop.arriveDate || stay.checkInDate >= stop.departDate;
  if (apart || (early && late))
    return `${stay.name} is ${verb} ${dateSpan(stay.checkInDate, stay.checkOutDate)}, but the Stop in ${stopName} is ${dateSpan(stop.arriveDate, stop.departDate)}`;
  return early
    ? `${stay.name} is ${verb} from ${longDayMonth(stay.checkInDate)}, but the Stop in ${stopName} starts on ${longDayMonth(stop.arriveDate)}`
    : `${stay.name} is ${verb} until ${longDayMonth(stay.checkOutDate)}, but the Stop in ${stopName} ends on ${longDayMonth(stop.departDate)}`;
}

const stopLink = (stop: RouteStop) => ({ type: "stop" as const, id: stop.id });
const legLink = (leg: RouteLeg) => ({ type: "leg" as const, id: leg.id });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export type RelativeDue =
  | { days: number; before: "trip_start" }
  | { days: number; before: "day"; day: number };

/** A manual To-do's due date: the fixed one, or one counted back from the Trip start or a Day. */
export function resolveDueDate(
  todo: { dueDate: string | null; dueRelative: RelativeDue | null },
  trip: { startDate: string },
): string | null {
  if (todo.dueRelative) {
    const anchor =
      todo.dueRelative.before === "trip_start"
        ? trip.startDate
        : addDays(trip.startDate, todo.dueRelative.day - 1);
    return addDays(anchor, -todo.dueRelative.days);
  }
  return todo.dueDate;
}
