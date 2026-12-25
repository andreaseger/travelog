import type { EntryStatus, HopMode } from "../schema/trip.ts";
import { estimateHop, suggestedHopMode } from "./hops.ts";
import { hoursProblem, type PlaceHours } from "./hours.ts";
import { type DayRide, type DayTravel, whereOnDay } from "./rides.ts";
import type { RouteSegment } from "./route.ts";
import { BUILT_IN_SETTINGS, type TravelModes, travelModeFrom } from "./settings.ts";
import { minutesToTime, timeToMinutes } from "./dates.ts";
import {
  computeTimes,
  latestStart,
  segmentClockMinutes,
  type TimedItem,
  type TimingItem,
  type TimingWarning,
} from "./timing.ts";

// A Day Plan is the stored entries (Visits and notes) woven around blocks derived from the route:
// leaving or checking out of last night's Stay, arriving on an overnight Segment, the Segments of
// selected Leg Options departing that date, and checking in to or returning to tonight's Stay.
// Entries remember the key of the block they follow (`afterBlock`), so a Visit can sit before
// check-out, at a Stopover after a Segment, or after check-in, and stays there when other blocks
// come or go. One nobody placed has no key: on a day between two Stops it goes where it is, before
// leaving the city it is in, at its Stopover between the two rides, or after arriving.

/** `afterBlock` of an entry placed before every block: the morning, before check-out. */
export const DAY_START = "start";
/** `afterBlock` of a Visit at a Stopover that was put after every block by hand. */
export const DAY_END = "end";

export type Place = {
  lat: number | null;
  lng: number | null;
  placeRef?: string | null;
  /** The Destination it is kept with, or a Stay's own. */
  destinationId?: string | null;
};

export type PlanStay = Place & {
  id: string;
  checkInDate: string;
  checkOutDate: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  bookingStatus: string;
};

export type PlanSegment = RouteSegment & {
  fromLat: number | null;
  fromLng: number | null;
  toLat: number | null;
  toLng: number | null;
};

export type PlanEntry = {
  id: string;
  kind: "visit" | "note";
  position: number;
  /**
   * The key of the block this entry follows; `DAY_START` for before all of them. Null leaves its
   * place to where it is, and without a day between two Stops means after all of them.
   */
  afterBlock: string | null;
  anchorTime: string | null;
  durationMin: number | null;
  status: EntryStatus;
  hopMode: HopMode | null;
  hopMinutes: number | null;
  idea: (Place & { durationMin: number; hours?: PlaceHours | null }) | null;
};

export type Hop = {
  mode: HopMode;
  minutes: number;
  meters: number | null;
  source: "manual" | "google" | "valhalla" | "estimate";
};

/** Looks up a cached route between two places; null when none is cached. */
export type RouteLookup = (
  from: Place,
  to: Place,
  mode: HopMode,
) => {
  mode: HopMode;
  minutes: number;
  meters: number | null;
  source: "google" | "valhalla" | "estimate";
} | null;

export type PlanBlock<S, G> =
  | { key: "stay:start" | "stay:end"; kind: "stay"; stay: S }
  | { key: "checkOut"; kind: "checkOut"; stay: S }
  | { key: "checkIn"; kind: "checkIn"; stay: S }
  | { key: string; kind: "segment"; segment: G }
  /** The end of an overnight Segment that departed on an earlier date. */
  | { key: string; kind: "arrival"; segment: G }
  /** A ride to or from a Stopover that no Segment gives the times of. */
  | { key: string; kind: "ride"; ride: DayRide };

export type PlanItem<E, S, G> = PlanBlock<S, G> | { key: string; kind: "visit" | "note"; entry: E };

export type TimedPlanItem<E, S, G> = PlanItem<E, S, G> &
  Omit<TimedItem, "key"> & {
    hop: Hop | null;
    anchor: string | null;
    /** Why a planned Visit doesn't fit the opening hours, in words. */
    hoursProblem: string | null;
  };

export type DayPlanResult<E, S, G> = {
  start: string;
  items: TimedPlanItem<E, S, G>[];
  warnings: TimingWarning[];
  totals: { walkMinutes: number; walkMeters: number; transitMinutes: number; roadMinutes: number };
};

/** Stable key for a place in the route cache: the provider's place id, else rounded coordinates. */
export function placeKey(place: Place): string | null {
  if (place.placeRef) return place.placeRef;
  if (place.lat == null || place.lng == null) return null;
  return `${place.lat.toFixed(5)},${place.lng.toFixed(5)}`;
}

const isTravelBlock = (block: PlanBlock<unknown, unknown>) =>
  block.kind === "segment" || block.kind === "arrival" || block.kind === "ride";

/** The derived blocks of a date, in time order. */
export function dayBlocks<S extends PlanStay, G extends PlanSegment>(
  date: string,
  stays: readonly S[],
  selectedSegments: readonly G[],
  rides: readonly DayRide[] = [],
): PlanBlock<S, G>[] {
  const active = stays.filter((s) => s.bookingStatus !== "cancelled");
  const lastNight = active.find((s) => s.checkInDate < date && date <= s.checkOutDate);
  const tonight = active.find((s) => s.checkInDate <= date && date < s.checkOutDate);
  const segments = selectedSegments
    .filter((s) => s.departDate === date)
    .sort((a, b) => a.departTime.localeCompare(b.departTime) || a.position - b.position);
  const arrivals = selectedSegments
    .filter((s) => s.departDate < date && s.arriveDate === date)
    .sort((a, b) => a.arriveTime.localeCompare(b.arriveTime) || a.position - b.position);

  const blocks: PlanBlock<S, G>[] = [];
  if (lastNight) {
    blocks.push(
      lastNight.checkOutDate === date
        ? { key: "checkOut", kind: "checkOut", stay: lastNight }
        : { key: "stay:start", kind: "stay", stay: lastNight },
    );
  }
  for (const segment of arrivals) blocks.push({ key: `arrival:${segment.id}`, kind: "arrival", segment });
  for (const segment of segments) blocks.push({ key: `segment:${segment.id}`, kind: "segment", segment });
  for (const ride of rides) {
    const before = ride.before === null ? -1 : blocks.findIndex((b) => b.key === ride.before);
    blocks.splice(before < 0 ? blocks.length : before, 0, { key: ride.key, kind: "ride", ride });
  }
  if (tonight) {
    blocks.push(
      tonight.checkInDate === date
        ? { key: "checkIn", kind: "checkIn", stay: tonight }
        : { key: "stay:end", kind: "stay", stay: tonight },
    );
  }
  return blocks;
}

/**
 * How many blocks come before an entry that follows `afterBlock`. A block that is gone falls back
 * by what it stood for: a Segment's Visits stay at the end of the day's travel (the arrival city),
 * check-in's at the end of the day, check-out's in the morning.
 */
function blocksBefore(blocks: readonly PlanBlock<unknown, unknown>[], afterBlock: string | null): number {
  if (afterBlock == null) return blocks.length;
  if (afterBlock === DAY_START) return 0;
  if (afterBlock === DAY_END) return blocks.length;
  const index = blocks.findIndex((b) => b.key === afterBlock);
  if (index >= 0) return index + 1;
  if (afterBlock.startsWith("segment:") || afterBlock.startsWith("arrival:")) {
    const lastTravel = blocks.findLastIndex(isTravelBlock);
    return lastTravel >= 0 ? lastTravel + 1 : blocks.length;
  }
  if (afterBlock === "checkIn" || afterBlock === "stay:end") return blocks.length;
  return 0;
}

type Placed = Pick<PlanEntry, "id" | "kind" | "position" | "afterBlock"> & { idea: PlanEntry["idea"] };

/** How many blocks come before a place on the day it belongs to, or null when nothing says so. */
function naturalSlot(
  blocks: readonly PlanBlock<unknown, unknown>[],
  travel: DayTravel | null | undefined,
  entry: Placed,
): number | null {
  const where = travel && whereOnDay(travel, entry);
  if (!where) return null;
  if (where === "reached") return blocks.length;
  if (where === "left") {
    const leaving = blocks.findIndex((b) => b.kind === "segment" || b.kind === "ride");
    if (leaving >= 0) return leaving;
    return blocks.length - (blocks.at(-1)?.key === "checkIn" ? 1 : 0);
  }
  const { afterBlock } = travel.stopovers[where.stopover]!;
  const index = blocks.findIndex((b) => b.key === afterBlock);
  return index >= 0 ? index + 1 : blocks.findLastIndex(isTravelBlock) + 1;
}

const isAtStopover = (travel: DayTravel | null | undefined, entry: Placed) => {
  const where = travel && whereOnDay(travel, entry);
  return !!where && typeof where === "object";
};

/**
 * How many blocks come before each entry, by id. One placed by hand stays there; a Visit at a
 * Stopover that only says "after check-in" was never placed (every new Visit used to end up
 * there), so it goes where it is, like one without a place. A note goes with the entry before it.
 */
function slotsOf(
  blocks: readonly PlanBlock<unknown, unknown>[],
  entries: readonly Placed[],
  travel: DayTravel | null | undefined,
): Map<string, number> {
  const firstFree = blocks.findIndex((b) => b.key !== "stay:start" && b.kind !== "arrival");
  const min = firstFree < 0 ? blocks.length : firstFree;
  const max = blocks.length - (blocks.at(-1)?.key === "stay:end" ? 1 : 0);
  const slots = new Map<string, number>();
  let last: number | null = null;
  for (const entry of [...entries].sort((a, b) => a.position - b.position)) {
    const { afterBlock } = entry;
    const isGone = !!afterBlock?.startsWith("ride:") && !blocks.some((b) => b.key === afterBlock);
    const isPlaced =
      afterBlock !== null &&
      !isGone &&
      !((afterBlock === "checkIn" || afterBlock === "stay:end") && isAtStopover(travel, entry));
    const slot: number = isPlaced
      ? blocksBefore(blocks, afterBlock)
      : (naturalSlot(blocks, travel, entry) ?? (travel ? last : null) ?? blocks.length);
    last = slot;
    slots.set(entry.id, Math.min(max, Math.max(min, slot)));
  }
  return slots;
}

/**
 * What to store as `afterBlock` for a day's new order, by entry id. `keys` has every entry and
 * block in order. A Visit put where it would go by itself stays without a key, so it follows when
 * the rides change; between the rides themselves a Visit at a Stopover always goes by itself.
 */
export function placesInOrder(
  keys: readonly string[],
  blocks: readonly PlanBlock<unknown, unknown>[],
  entries: readonly Placed[],
  travel: DayTravel | null | undefined,
): Map<string, string | null> {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const places = new Map<string, string | null>();
  let afterBlock = DAY_START;
  let before = 0;
  for (const key of keys) {
    const entry = byId.get(key);
    if (!entry) {
      const index = blocks.findIndex((b) => b.key === key);
      if (index < 0) continue;
      afterBlock = key;
      before = index + 1;
      continue;
    }
    if (naturalSlot(blocks, travel, entry) === before) places.set(key, null);
    else if (!isAtStopover(travel, entry)) places.set(key, afterBlock);
    else if (afterBlock.startsWith("ride:")) places.set(key, null);
    else places.set(key, before === blocks.length ? DAY_END : afterBlock);
  }
  return places;
}

/**
 * Orders entries around the blocks. Nothing goes before leaving the Stay or landing, or after
 * returning to the Stay.
 */
export function daySequence<E extends PlanEntry, S, G>(
  blocks: readonly PlanBlock<S, G>[],
  entries: readonly E[],
  travel?: DayTravel | null,
): PlanItem<E, S, G>[] {
  const slots = slotsOf(blocks, entries, travel);
  const slot = (e: E) => slots.get(e.id)!;
  const sorted = [...entries].sort((a, b) => slot(a) - slot(b) || a.position - b.position);
  const items: PlanItem<E, S, G>[] = [];
  let next = 0;
  for (let i = 0; i <= blocks.length; i++) {
    while (next < sorted.length && slot(sorted[next]!) === i) {
      const entry = sorted[next++]!;
      items.push({ key: entry.id, kind: entry.kind, entry });
    }
    if (i < blocks.length) items.push(blocks[i]!);
  }
  return items;
}

/**
 * Builds a Day Plan with its Hops and estimated times. A day that begins by landing after an
 * overnight Segment starts at the landing. Otherwise it starts at the Day's own start time, else
 * (on a Travel Day) just in time for its first Anchor (usually the first Segment) and check-out,
 * or at the Trip default when that is earlier and the Stay is kept or a ride comes first; else at
 * the Trip default.
 */
export function buildDayPlan<E extends PlanEntry, S extends PlanStay, G extends PlanSegment>(input: {
  date: string;
  tripDayStart: string;
  dayStartOverride?: string | null;
  dayEnd?: string | null;
  stays: readonly S[];
  selectedSegments: readonly G[];
  /** Of a day between two Stops: its rides and Stopovers (see `dayTravel`). */
  travel?: DayTravel | null;
  entries: readonly E[];
  /** How to get around; without it, as the app comes. */
  travelModes?: TravelModes;
  lookupRoute?: RouteLookup;
}): DayPlanResult<E, S, G> {
  const blocks = dayBlocks(input.date, input.stays, input.selectedSegments, input.travel?.rides);
  const sequence = daySequence(blocks, input.entries, input.travel);
  const isTravelDay = blocks.some(isTravelBlock);

  const travelModes = input.travelModes ?? {
    destinations: [],
    elsewhere: BUILT_IN_SETTINGS.travelMode,
  };
  let lastPlace: Place | null = null;
  const timed = sequence.map((item) => {
    const { arrival, departure } = placesOf(item);
    const override = "entry" in item ? item.entry : null;
    const hop = arrival ? resolveHop(lastPlace, arrival, override, travelModes, input.lookupRoute) : null;
    if (departure) lastPlace = departure;
    return { item, hop, anchor: anchorOf(item) };
  });

  const timing = timed.map(({ item, hop, anchor }) => ({
    key: item.key,
    hopMinutes: hop?.minutes ?? 0,
    durationMinutes: durationOf(item),
    anchor,
    deadline: item.kind === "checkOut" ? item.stay.checkOutTime : null,
  }));
  const first = sequence[0];
  const isOpen = first?.key === "stay:start" || blocks.find(isTravelBlock)?.kind === "ride";
  const start =
    first?.kind === "arrival"
      ? first.segment.arriveTime
      : (input.dayStartOverride ??
        (isTravelDay ? travelStart(timing, isOpen ? input.tripDayStart : null) : null) ??
        input.tripDayStart);

  const { items: times, warnings } = computeTimes({ start, end: input.dayEnd, items: timing });

  const totals = { walkMinutes: 0, walkMeters: 0, transitMinutes: 0, roadMinutes: 0 };
  for (const { hop } of timed) {
    if (!hop) continue;
    if (hop.mode === "walk") {
      totals.walkMinutes += hop.minutes;
      totals.walkMeters += hop.meters ?? 0;
    } else if (hop.mode === "transit") totals.transitMinutes += hop.minutes;
    else totals.roadMinutes += hop.minutes;
  }

  return {
    start,
    items: timed.map(({ item, hop, anchor }, i) => {
      const { key: _key, ...time } = times[i]!;
      const problem = hoursProblemOf(item, input.date, anchor ? time.arriveMinutes : null);
      return { ...item, ...time, hop, anchor, hoursProblem: problem };
    }),
    warnings,
    totals,
  };
}

/**
 * A Travel Day's start: just in time for its first Anchor and any deadline before it, such as
 * check-out ("by 11:00" is a deadline, not a start). When you leave from a Stay you keep, no later
 * than the usual start.
 */
function travelStart(items: readonly TimingItem[], usualStart: string | null): string | null {
  const latest = latestStart(items);
  if (latest == null) return usualStart;
  const usual = usualStart ? timeToMinutes(usualStart) : Infinity;
  return minutesToTime(Math.max(0, Math.min(latest, usual)));
}

function isLocated(place: Place | null | undefined): place is Place & { lat: number; lng: number } {
  return place?.lat != null && place.lng != null;
}

/** Where you arrive for an item and where you leave it from; skipped Visits and notes have neither. */
function placesOf<E extends PlanEntry, S extends PlanStay, G extends PlanSegment>(
  item: PlanItem<E, S, G>,
): { arrival: Place | null; departure: Place | null } {
  switch (item.kind) {
    case "stay":
    case "checkOut":
    case "checkIn":
      return { arrival: item.stay, departure: item.stay };
    case "segment":
      return {
        arrival: { lat: item.segment.fromLat, lng: item.segment.fromLng },
        departure: { lat: item.segment.toLat, lng: item.segment.toLng },
      };
    case "arrival": {
      const landed = { lat: item.segment.toLat, lng: item.segment.toLng };
      return { arrival: landed, departure: landed };
    }
    // Its estimate has the way to the station and back.
    case "ride":
      return { arrival: null, departure: { lat: item.ride.toLat, lng: item.ride.toLng } };
    case "visit":
    case "note": {
      const idea = item.entry.status === "skipped" ? null : item.entry.idea;
      return { arrival: idea, departure: idea };
    }
  }
}

function hoursProblemOf<E extends PlanEntry, S, G>(
  item: PlanItem<E, S, G>,
  date: string,
  anchorMinutes: number | null,
): string | null {
  if (item.kind !== "visit" || item.entry.status !== "planned") return null;
  return hoursProblem(item.entry.idea?.hours, date, {
    anchorMinutes,
    durationMin: item.entry.durationMin,
  });
}

function anchorOf<E extends PlanEntry, S, G extends PlanSegment>(item: PlanItem<E, S, G>): string | null {
  if (item.kind === "segment") return item.segment.departTime;
  if (item.kind === "arrival") return item.segment.arriveTime;
  if (item.kind === "visit" || item.kind === "note") {
    return item.entry.status === "skipped" ? null : item.entry.anchorTime;
  }
  return null;
}

function durationOf<E extends PlanEntry, S, G extends PlanSegment>(item: PlanItem<E, S, G>): number {
  if (item.kind === "segment") return segmentClockMinutes(item.segment);
  if (item.kind === "ride") return item.ride.minutes;
  if (item.kind === "visit") {
    if (item.entry.status === "skipped") return 0;
    return item.entry.durationMin ?? item.entry.idea?.durationMin ?? 0;
  }
  if (item.kind === "note") return item.entry.durationMin ?? 0;
  return 0;
}

/**
 * The mode is the Hop's own, else what suits the distance by the travel mode where it starts. The
 * minutes are those set by hand, then a cached route's in that mode, then the distance estimate.
 */
function resolveHop(
  from: Place | null,
  to: Place,
  override: { hopMode: HopMode | null; hopMinutes: number | null } | null,
  travelModes: TravelModes,
  lookupRoute: RouteLookup | undefined,
): Hop | null {
  const located = isLocated(from) && isLocated(to);
  const travelMode = from ? travelModeFrom(from, travelModes) : travelModes.elsewhere;
  const mode = override?.hopMode ?? (located ? suggestedHopMode(from, to, travelMode) : travelMode);
  if (override?.hopMinutes != null) {
    return { mode, minutes: override.hopMinutes, meters: null, source: "manual" };
  }
  if (!located) return null;
  const cached = lookupRoute?.(from, to, mode);
  if (cached) return cached;
  return { ...estimateHop(from, to, mode), source: "estimate" };
}
