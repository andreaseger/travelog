import { addDays, dateRuns, dateSpan, longDayMonth, weekdayDate, zonedToUtc } from "./dates.ts";
import { type EntryConflict, entryConflicts } from "./entryconflicts.ts";
import { bookingModeWords, legOptionModes } from "./modes.ts";
import type { NearDestination, Stopover } from "./nearness.ts";
import { legRuns, type StoredStopover } from "./rides.ts";
import {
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
  /** Of a "leg" To-do about one ride: the keys of the Stopovers it starts and ends at, null for the Stops. */
  ride?: { from: string | null; to: string | null };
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
  /** Each Leg's Stopovers in order, by Leg id, and those of them that are stored. */
  stopovers?: ReadonlyMap<string, readonly Stopover[]>;
  stored?: readonly StoredStopover[];
  /** A Leg before this date gets no To-dos for its single rides. */
  today?: string;
  /** Day Plan entries; left out, they aren't checked. */
  entries?: readonly RouteEntry[];
  /** The Destinations by id, with where they are and their reach, to check the entries against. */
  destinations?: ReadonlyMap<string, NearDestination>;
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
    const segs = segmentsByLeg.get(leg.id) ?? [];
    const fromStop = stops.find((s) => s.id === leg.fromStopId);
    const toStop = stops.find((s) => s.id === leg.toStopId);
    const leaves = leg.fromStopId === null ? trip.startDate : fromStop?.departDate;
    const stopovers = input.stopovers?.get(leg.id) ?? [];
    let runs = legRuns(leg, stopovers, input.stored ?? [], input.options);
    // Once the day is over, a Leg nobody chose anything for keeps its one To-do.
    const isOver = !!input.today && !!toStop && toStop.arriveDate < input.today;
    if (isOver && runs.every((r) => !r.option)) runs = [{ from: 0, to: stopovers.length + 1, option: null }];
    for (const { from, to, option } of runs) {
      const isWhole = from === 0 && to > stopovers.length;
      const [start, end] = [stopovers[from - 1], stopovers[to - 1]];
      const suffix = from === 0 ? leg.id : `${leg.id}:${start!.key}`;
      const ends = `${start?.name ?? nameOf(leg.fromStopId)} → ${end?.name ?? nameOf(leg.toStopId)}`;
      const about = {
        link: legLink(leg),
        ...(!isWhole && { ride: { from: start?.key ?? null, to: end?.key ?? null } }),
      };
      if (!option) {
        if (isOver && !isWhole) continue;
        todos.push({
          key: `leg-unselected:${suffix}`,
          kind: "gap",
          title: `Choose how to travel ${ends}`,
          ...about,
        });
        continue;
      }
      const own = segs.filter((s) => s.legOptionId === option.id);
      if (option.bookingStatus !== "booked" && option.bookingStatus !== "noBooking") {
        const what = bookingModeWords(
          legOptionModes({
            mode: option.mode ?? null,
            segments: own.flatMap(({ mode }) => (mode ? [{ mode }] : [])),
          }),
        );
        todos.push({
          key: `leg-unbooked:${suffix}`,
          kind: "gap",
          title: what ? `Book the ${what} ${ends}` : `Book ${ends}`,
          ...about,
        });
      }
      const first = own[0];
      if (option.bookingStatus !== "booked" || !first || !leaves) continue;
      if (from === 0 && first.departDate !== leaves) {
        todos.push({
          key: `leg-date:${leg.id}`,
          kind: "conflict",
          title: `${ends} is booked for ${weekdayDate(first.departDate)}, but ${leg.fromStopId === null ? "the Trip starts" : `the Stop in ${nameOf(leg.fromStopId)} ends`} on ${weekdayDate(leaves)}`,
          ...about,
        });
      } else if (
        from > 0 &&
        (first.departDate < leaves || (toStop && first.departDate > toStop.arriveDate))
      ) {
        const early = first.departDate < leaves;
        todos.push({
          key: `leg-date:${suffix}`,
          kind: "conflict",
          title: `${ends} is booked for ${weekdayDate(first.departDate)}, but the Stop in ${nameOf(early ? leg.fromStopId : leg.toStopId)} ${early ? "ends" : "starts"} on ${weekdayDate(early ? leaves : toStop!.arriveDate)}`,
          ...about,
        });
      }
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
    travelled,
    stopovers: input.legs.filter(isOnRoute).flatMap((leg) => {
      const [from, to] = [leg.fromStopId, leg.toStopId].map((id) => stops.find((s) => s.id === id));
      const given = (input.stopovers?.get(leg.id) ?? []).filter((s) => s.given);
      return from && to ? given.map((s) => ({ ...s, fromDate: from.departDate, toDate: to.arriveDate })) : [];
    }),
    destinations: input.destinations ?? new Map(),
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
