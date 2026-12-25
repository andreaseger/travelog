import { addDays, daysBetween, timeToMinutes, zonedToUtc } from "@travelog/domain/rules";
import type { Overview } from "../../data/trip.ts";
import { formatDateRange, formatDuration, formatShortDate } from "./format.ts";

export type OverviewStop = Overview["stops"][number];
export type OverviewLeg = Overview["legs"][number];
export type OverviewTodo = Overview["todos"][number];

type SegmentTimes = {
  departDate: string;
  departTime: string;
  departTz: string;
  arriveDate: string;
  arriveTime: string;
  arriveTz: string;
};

export type LegSummary = {
  /** "10:00 → 12:40", with "+1" when it arrives on a later date (local times at each end). */
  times: string;
  /** Door to door, from the first departure to the last arrival, across time zones. */
  minutes: number;
  /** What a clock is set forward (or back, below 0) by on the way, in minutes. */
  clock: number;
  departDate: string;
};

/** What a Leg row shows for a Leg Option's Segments: times and duration. */
export function legSummary(segments: readonly SegmentTimes[]): LegSummary | null {
  const first = segments[0];
  const last = segments.at(-1);
  if (!first || !last) return null;
  const days = daysBetween(first.departDate, last.arriveDate);
  const minutes =
    (zonedToUtc(last.arriveDate, last.arriveTime, last.arriveTz) -
      zonedToUtc(first.departDate, first.departTime, first.departTz)) /
    60_000;
  return {
    times: `${first.departTime} → ${last.arriveTime}${days > 0 ? `+${days}` : ""}`,
    minutes,
    clock: days * 1440 + timeToMinutes(last.arriveTime) - timeToMinutes(first.departTime) - minutes,
    departDate: first.departDate,
  };
}

/**
 * What a clock is set forward or back by on a Leg: by the times of what is chosen, else by the time
 * zones of its two ends on the day it starts.
 */
export function legClock(overview: Overview, leg: OverviewLeg): number {
  const summary = legSummary(leg.selected?.segments ?? []);
  if (summary) return summary.clock;
  const from = overview.stops.find((s) => s.id === leg.fromStopId);
  const to = overview.stops.find((s) => s.id === leg.toStopId);
  const zoneOf = (stop: OverviewStop | undefined) =>
    stop
      ? overview.destinations.find((d) => d.id === stop.destinationId)!.timeZone
      : overview.trip.homeTimeZone;
  const date = from?.departDate ?? overview.trip.startDate;
  return (zonedToUtc(date, "12:00", zoneOf(from)) - zonedToUtc(date, "12:00", zoneOf(to))) / 60_000;
}

/** "clocks +8 h", or nothing when they stay as they are. */
export const clockText = (minutes: number) =>
  minutes !== 0 && `clocks\u00a0${minutes > 0 ? "+" : "−"}${formatDuration(Math.abs(minutes))}`;

/** "Clocks go back 1 h", where there is room for words. */
export const clockWords = (minutes: number) =>
  minutes !== 0 && `Clocks go ${minutes > 0 ? "forward" : "back"} ${formatDuration(Math.abs(minutes))}`;

/** "train or bus": the modes a Leg shows, in words, each once. */
export function modeWords(all: readonly string[], joiner: "or" | "and" = "or"): string {
  const modes = [...new Set(all)];
  if (modes.length < 2) return modes.join("");
  return `${modes.slice(0, -1).join(", ")} ${joiner} ${modes.at(-1)}`;
}

/**
 * ", by train" for the accessible name of a Leg or a ride. Left out when its title says it already
 * ("Train"); ways of travelling not decided yet are always said.
 */
export function byModes(
  title: string | null | undefined,
  { modes, modesTentative }: { modes: readonly string[]; modesTentative: boolean },
): string {
  if (!modes.length) return "";
  if (modesTentative) return `, ideally ${modeWords(modes)}`;
  const said = title?.toLowerCase().split(/[^\p{L}]+/u) ?? [];
  if (modes.every((mode) => said.includes(modeWords([mode]).toLowerCase()))) return "";
  return `, by ${modeWords(modes, "and")}`;
}

type RideLeg<S> = {
  stopovers: readonly { key: string; name: string }[];
  rides: readonly { from: string | null; to: string | null; segmentIds: readonly string[] }[];
  selected: { segments: readonly S[] } | null;
};

/** The Segments of what is chosen on a Leg that are travelled on one of its rides. */
export const segmentsOfRide = <S extends { id: string }>(
  leg: RideLeg<S>,
  ride: { segmentIds: readonly string[] },
) => leg.selected?.segments.filter((s) => ride.segmentIds.includes(s.id)) ?? [];

/** Where a ride (or several in a row) starts and ends: a Stopover's name, or that of the Leg's Stop. */
export function rideEnds(
  leg: Pick<RideLeg<unknown>, "stopovers">,
  ride: { from: string | null; to: string | null },
  /** The names of the Leg's two Stops. */
  ends: readonly [string, string],
): [string, string] {
  const nameOf = (key: string) => leg.stopovers.find((s) => s.key === key)?.name ?? "?";
  return [ride.from === null ? ends[0] : nameOf(ride.from), ride.to === null ? ends[1] : nameOf(ride.to)];
}

/** "Osaka → Himeji → Onomichi" */
export const legRoute = (
  leg: Pick<RideLeg<unknown>, "stopovers"> | undefined,
  ends: readonly [string, string],
) => [ends[0], ...(leg?.stopovers ?? []).map((s) => s.name), ends[1]].join(" → ");

/** The rides of a Leg a To-do is about: all of them unless it names some. */
export function ridesOfTodo(leg: OverviewLeg, todo: OverviewTodo): OverviewLeg["rides"] {
  if (!todo.ride) return leg.rides;
  const { from, to } = todo.ride;
  const first = leg.rides.findIndex((r) => r.from === from);
  const last = leg.rides.findIndex((r) => r.to === to);
  return first < 0 || last < first ? leg.rides : leg.rides.slice(first, last + 1);
}

/** "3 Visits · no night" as its parts, or that nothing is planned there. */
export const stopoverText = (visits: number): string[] =>
  visits ? [`${visits} ${visits === 1 ? "Visit" : "Visits"}`, "no night"] : ["nothing planned yet"];

/** "+2 options" when a Leg has alternatives besides the selected one. */
export function moreOptionsText(optionCount: number, hasSelection: boolean): string | null {
  const others = hasSelection ? optionCount - 1 : optionCount;
  if (others <= 0) return null;
  return `+${others} option${others === 1 ? "" : "s"}`;
}

export type LegSlot = {
  kind: "leg";
  /** The Stops it connects; null is Home. */
  fromStopId: string | null;
  toStopId: string | null;
  leg: OverviewLeg | undefined;
  /**
   * Nights between the two Stops that neither a Stop nor the selected Leg Option covers (an
   * overnight flight covers its night); negative when the Stops overlap.
   */
  gapNights: number;
  todos: OverviewTodo[];
};

export type StopSlot = { kind: "stop"; stop: OverviewStop; todos: OverviewTodo[] };
export type HomeSlot = { kind: "home"; end: "start" | "end"; date: string };
export type TimelineRow = HomeSlot | LegSlot | StopSlot;

/**
 * Which Stop or Leg each generated To-do belongs to (a Stay's goes to its Stop, a Segment's to its
 * Leg). A day's belongs to no row of the route.
 */
export function todoOwner(
  overview: Overview,
  todo: OverviewTodo,
): { type: "stop" | "leg"; id: string } | null {
  const { type, id } = todo.link;
  if (type === "stop" || type === "leg") return { type, id };
  if (type === "day") return null;
  if (type === "stay") {
    const stop = overview.stops.find((s) => s.stays.some((st) => st.id === id));
    return stop ? { type: "stop", id: stop.id } : null;
  }
  const leg = overview.legs.find((l) => l.selected?.segments.some((sg) => sg.id === id));
  return leg ? { type: "leg", id: leg.id } : null;
}

/**
 * The timeline top to bottom: Home, then each Stop with the Leg slot before it, the Leg back,
 * and Home again. A "no Leg" To-do sits on the slot it is about, all others on their Stop or Leg.
 */
export function timelineRows(overview: Overview): TimelineRow[] {
  const { trip, stops, legs, todos } = overview;
  const ownTodos = (type: "stop" | "leg", id: string) =>
    todos.filter((t) => {
      if (t.key.startsWith("no-leg:")) return false;
      const owner = todoOwner(overview, t);
      return owner?.type === type && owner.id === id;
    });
  const slot = (from: OverviewStop | null, to: OverviewStop | null): LegSlot => {
    const leg = legs.find((l) => l.fromStopId === (from?.id ?? null) && l.toStopId === (to?.id ?? null));
    const start = from ? from.departDate : trip.startDate;
    const end = to ? to.arriveDate : trip.endDate;
    const noLegKey = `no-leg:${from?.id ?? "home"}:${to?.id ?? "home"}`;
    const segments = leg?.selected?.segments ?? [];
    const onBoard =
      segments.length > 0 && segments[0]!.departDate <= start && segments.at(-1)!.arriveDate >= end;
    const gap = daysBetween(start, end);
    return {
      kind: "leg",
      fromStopId: from?.id ?? null,
      toStopId: to?.id ?? null,
      leg,
      gapNights: gap > 0 && onBoard ? 0 : gap,
      todos: [...todos.filter((t) => t.key === noLegKey), ...(leg ? ownTodos("leg", leg.id) : [])],
    };
  };

  const rows: TimelineRow[] = [{ kind: "home", end: "start", date: trip.startDate }];
  if (stops.length === 0) {
    rows.push({ kind: "home", end: "end", date: trip.endDate });
    return rows;
  }
  stops.forEach((stop, index) => {
    rows.push(slot(stops[index - 1] ?? null, stop));
    rows.push({ kind: "stop", stop, todos: ownTodos("stop", stop.id) });
  });
  rows.push(slot(stops.at(-1)!, null));
  rows.push({ kind: "home", end: "end", date: trip.endDate });
  return rows;
}

/** Legs whose Stops are no longer next to each other (after a reorder): they show up apart. */
export function offRouteLegs(overview: Overview): OverviewLeg[] {
  const ids: (string | null)[] = [null, ...overview.stops.map((s) => s.id), null];
  const onRoute = (l: OverviewLeg) =>
    ids.some((id, i) => i + 1 < ids.length && id === l.fromStopId && ids[i + 1] === l.toStopId);
  return overview.legs.filter((l) => !onRoute(l));
}

/**
 * Sensible dates for a new Stop at `position`, within the Trip's dates: right after the Stop before
 * it, for 2 nights (or the gap to the next Stop), cut at the Trip end. With no free nights left
 * there, the last 2 nights before it; the overlap then shows on the calendar and as a To-do.
 */
export function newStopDates(
  overview: Overview,
  position: number,
): { arriveDate: string; departDate: string } {
  const { startDate, endDate } = overview.trip;
  const before = overview.stops[position - 1];
  const after = overview.stops[position];
  const arriveDate = before?.departDate ?? startDate;
  const room = after ? daysBetween(arriveDate, after.arriveDate) : 0;
  const nights = room >= 1 ? room : 2;
  const departDate = addDays(arriveDate, nights);
  if (departDate <= endDate) return { arriveDate, departDate };
  if (daysBetween(arriveDate, endDate) >= 1) return { arriveDate, departDate: endDate };
  const latest = addDays(endDate, -2);
  return { arriveDate: latest < startDate ? startDate : latest, departDate: endDate };
}

const oneConflict: Record<string, string> = {
  "stay-dates": "A booked Stay no longer matches the route.",
  "leg-date": "A booked Leg no longer matches the route.",
  "leg-off-route": "A booked Leg connects Stops that are no longer next to each other.",
  "segment-overlap": "Two Segments of a Leg don't fit together.",
};

/** What is wrong, in a sentence: the one Conflict by its kind, several together. */
export function conflictText(conflicts: readonly OverviewTodo[]): string {
  const [only] = conflicts;
  if (conflicts.length !== 1) return "Planned or booked things don't match the route.";
  return oneConflict[only!.key.split(":")[0]!] ?? `${only!.title}.`;
}

/**
 * A Conflict in its Route row, which names the Stop, the Stay or the Leg already: "Booked from 27
 * Dec, but this Stop starts on 28 Dec". The whole sentence where it can't be said shorter.
 */
export function shortConflict(overview: Overview, todo: OverviewTodo): string {
  const [rule, id] = todo.key.split(":");
  const day = formatShortDate;
  if (rule === "stay-dates") {
    const stop = overview.stops.find((s) => s.stays.some((stay) => stay.id === todo.link.id));
    const stay = stop?.stays.find((s) => s.id === todo.link.id);
    if (!stop || !stay) return todo.title;
    const what = stay.bookingStatus === "booked" ? "Booked" : "Planned";
    const early = stay.checkInDate < stop.arriveDate;
    const late = stay.checkOutDate > stop.departDate;
    const apart = stay.checkOutDate <= stop.arriveDate || stay.checkInDate >= stop.departDate;
    if (apart || (early && late))
      return `${what} for ${formatDateRange(stay.checkInDate, stay.checkOutDate)}, but this Stop is ${formatDateRange(stop.arriveDate, stop.departDate)}`;
    return early
      ? `${what} from ${day(stay.checkInDate)}, but this Stop starts on ${day(stop.arriveDate)}`
      : `${what} until ${day(stay.checkOutDate)}, but this Stop ends on ${day(stop.departDate)}`;
  }
  if (rule === "leg-date") {
    const leg = overview.legs.find((l) => l.id === id);
    const booked = leg?.selected?.segments[0]?.departDate;
    if (!leg || !booked || leg.stopovers.length) return todo.title;
    const from = overview.stops.find((s) => s.id === leg.fromStopId);
    const name = overview.destinations.find((d) => d.id === from?.destinationId)?.name;
    return from
      ? `Booked for ${day(booked)}, but ${name} ends on ${day(from.departDate)}`
      : `Booked for ${day(booked)}, but the Trip starts on ${day(overview.trip.startDate)}`;
  }
  return todo.title;
}
