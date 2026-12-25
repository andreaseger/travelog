import {
  buildDayPlan,
  dayBlocks,
  placeKey,
  placesInOrder,
  timeToMinutes,
  type Place,
  type RouteLookup,
} from "@travelog/domain/rules";
import type { DayPlan, PlanItem } from "../../data/day.ts";
import { localNow } from "../tripClock.ts";

// Client-side Day Plan logic: picking Next up, live times while reordering (the same domain rules
// the server uses, fed with the Hops the server already resolved).

export type VisitItem = Extract<PlanItem, { kind: "visit" | "note" }>;
export type SegmentItem = Extract<PlanItem, { kind: "segment" }>;
/** Landing after an overnight Segment that left on an earlier date. */
export type ArrivalItem = Extract<PlanItem, { kind: "arrival" }>;
/** A ride to or from a Stopover that no Segment gives the times of. */
export type RideItem = Extract<PlanItem, { kind: "ride" }>;
export type Entry = VisitItem["entry"];
export type EntryPatch = Partial<
  Pick<Entry, "status" | "anchorTime" | "durationMin" | "hopMode" | "hopMinutes" | "price" | "currency">
>;

export const isEntry = (item: PlanItem): item is VisitItem => item.kind === "visit" || item.kind === "note";
export const isVisit = (item: PlanItem): item is VisitItem & { kind: "visit" } => item.kind === "visit";

/**
 * Leaving the Stay in the morning or landing after an overnight Segment, and coming back to the
 * Stay at night, frame the day and never move.
 */
export const isFrame = (item: PlanItem) =>
  item.key === "stay:start" || item.key === "stay:end" || item.kind === "arrival";

/**
 * The next thing to do: the first planned Visit or Segment after the last Visit marked done or
 * skipped. On today's plan a Segment that has already left (by `nowMinutes`) is passed over.
 */
export function pickNextUp(items: readonly PlanItem[], nowMinutes?: number): VisitItem | SegmentItem | null {
  let lastDone = -1;
  items.forEach((item, i) => {
    if (isEntry(item) && item.kind === "visit" && item.entry.status !== "planned") lastDone = i;
  });
  const candidate = (item: PlanItem, i: number): item is VisitItem | SegmentItem => {
    if (i <= lastDone) return false;
    if (item.kind === "visit") return item.entry.status === "planned";
    if (item.kind === "segment") return nowMinutes === undefined || item.leaveMinutes > nowMinutes;
    return false;
  };
  for (const [i, item] of items.entries()) if (candidate(item, i)) return item;
  return null;
}

/** The Stay you sleep in after this day, if any. */
export function tonight(plan: Pick<DayPlan, "items">) {
  for (const item of plan.items.toReversed())
    if (item.kind === "checkIn" || item.key === "stay:end") return "stay" in item ? item.stay : null;
  return null;
}

/** The next Segment of the day from `after` on (a Travel Day's ticket card). */
export function nextSegment(items: readonly PlanItem[], nowMinutes?: number): SegmentItem | null {
  const found = items.find(
    (item): item is SegmentItem =>
      item.kind === "segment" && (nowMinutes === undefined || item.leaveMinutes > nowMinutes),
  );
  return found ?? null;
}

/** Every key of the day in order, as `PUT /days/:date/order` takes it. */
export const orderOf = (plan: Pick<DayPlan, "items">) => plan.items.map((item) => item.key);

/**
 * The Day Plan as it would be with another order or changed entries: positions and the blocks
 * before each entry follow `keys` (every item's key, blocks included), and times, Hops and warnings
 * are recomputed with the domain rules. Hops between places the server already resolved are
 * reused; new pairs get the distance estimate, as on the server.
 */
export function recomputePlan(
  plan: DayPlan,
  change: { keys?: readonly string[]; patch?: Record<string, EntryPatch>; remove?: string } = {},
): DayPlan {
  const byKey = new Map(plan.items.map((item) => [item.key, item]));
  const { travel } = plan;
  const keys = (change.keys ?? orderOf(plan)).filter((key) => byKey.has(key) && key !== change.remove);
  const stays = new Map<string, Extract<PlanItem, { stay: unknown }>["stay"]>();
  const segments: SegmentItem["segment"][] = [];
  const entries: Entry[] = [];
  for (const key of keys) {
    const item = byKey.get(key)!;
    if (isEntry(item)) {
      entries.push({ ...item.entry, ...change.patch?.[key], position: entries.length });
      continue;
    }
    if (item.kind === "segment" || item.kind === "arrival") segments.push(item.segment);
    else if (item.kind !== "ride") stays.set(item.stay.id, item.stay);
  }
  const blocks = dayBlocks(plan.date, [...stays.values()], segments, travel?.rides);
  // Without a new order every entry stays placed as it is stored.
  const places = change.keys
    ? placesInOrder(keys, blocks, entries, travel)
    : new Map(entries.map((entry) => [entry.id, entry.afterBlock]));
  const result = buildDayPlan({
    date: plan.date,
    tripDayStart: plan.start,
    dayStartOverride: plan.settings.startTime,
    dayEnd: plan.settings.endTime,
    stays: [...stays.values()],
    selectedSegments: segments,
    travel,
    entries: entries.map((entry) => ({ ...entry, afterBlock: places.get(entry.id) ?? null })),
    travelModes: plan.travelModes,
    lookupRoute: knownHops(plan),
  });
  return { ...plan, ...result, items: result.items as unknown as DayPlan["items"] };
}

/**
 * The Day Plan with an entry added at its end (before going back to the Stay), or on a Travel Day
 * where it is on the way, as on the server.
 */
export function withEntry(plan: DayPlan, entry: Entry): DayPlan {
  if (plan.items.some((item) => item.key === entry.id)) return plan;
  const placed = {
    key: entry.id,
    kind: entry.kind,
    entry: { ...entry, afterBlock: null },
  } as unknown as PlanItem;
  const items = [...plan.items];
  const last = items.at(-1);
  items.splice(last?.key === "stay:end" ? -1 : items.length, 0, placed);
  return recomputePlan({ ...plan, items });
}

/** Where an item is reached and where it is left from, as in the domain rules. */
function placesOf(item: PlanItem): { arrival: Place | null; departure: Place | null } {
  if (item.kind === "segment") {
    const s = item.segment;
    return { arrival: { lat: s.fromLat, lng: s.fromLng }, departure: { lat: s.toLat, lng: s.toLng } };
  }
  if (item.kind === "arrival") {
    const landed = { lat: item.segment.toLat, lng: item.segment.toLng };
    return { arrival: landed, departure: landed };
  }
  if (isEntry(item)) {
    const idea = item.entry.status === "skipped" ? null : item.entry.idea;
    return { arrival: idea, departure: idea };
  }
  if (item.kind === "ride")
    return { arrival: null, departure: { lat: item.ride.toLat, lng: item.ride.toLng } };
  return { arrival: item.stay, departure: item.stay };
}

function knownHops(plan: DayPlan): RouteLookup {
  const known = new Map<string, NonNullable<ReturnType<RouteLookup>>>();
  let last: Place | null = null;
  for (const item of plan.items) {
    const { arrival, departure } = placesOf(item);
    const from = last && placeKey(last);
    const to = arrival && placeKey(arrival);
    if (item.hop && item.hop.source !== "manual" && from && to) {
      known.set(`${from}>${to}>${item.hop.mode}`, { ...item.hop, source: item.hop.source });
    }
    if (departure) last = departure;
  }
  return (from, to, mode) => known.get(`${placeKey(from)}>${placeKey(to)}>${mode}`) ?? null;
}

/** Keys whose arrival time differs between two versions of a day. */
/**
 * The keys whose place a reorder changed, when one item moved (a drag, Move up or Move down): that
 * item, or both neighbours of a swap, which reads the same either way. Empty when nothing moved or
 * the orders differ by more than one move.
 */
export function movedKeys(before: readonly string[], after: readonly string[]): string[] {
  if (before.length !== after.length) return [];
  let first = 0;
  while (first < before.length && before[first] === after[first]) first++;
  if (first === before.length) return [];
  // Moved down: the first changed place held it before; moved up: it holds it now.
  const without = (keys: readonly string[], key: string) => keys.filter((k) => k !== key).join("\n");
  return [...new Set([before[first]!, after[first]!])].filter(
    (key) => without(before, key) === without(after, key),
  );
}

export function changedTimes(before: DayPlan, after: DayPlan): string[] {
  const old = new Map(before.items.map((item) => [item.key, item.arrive]));
  return after.items
    .filter((item) => old.has(item.key) && old.get(item.key) !== item.arrive)
    .map((i) => i.key);
}

export { formatDuration } from "../route/format.ts";

/** `1.2 km` or `350 m`. */
export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const longWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const longMonths = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function parts(date: string) {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
  return { weekday: d.getUTCDay(), day: d.getUTCDate(), month: d.getUTCMonth() };
}

/** `Fri 18 Dec`. */
export function shortDate(date: string): string {
  const p = parts(date);
  return `${weekdays[p.weekday]} ${p.day} ${months[p.month]}`;
}

/** `Friday 18 December`. */
export function longDate(date: string): string {
  const p = parts(date);
  return `${longWeekdays[p.weekday]} ${p.day} ${longMonths[p.month]}`;
}

/** `Fri`. */
export function weekdayOf(date: string): string {
  return weekdays[parts(date).weekday]!;
}

/** Minutes since midnight where the traveller is (`DayContext.timeZone`), to compare with a day's times. */
export function nowMinutes(timeZone: string | undefined, now = new Date()): number {
  return localNow(now, timeZone).minutes;
}

/** "19:00" → minutes, tolerating the "+1" the domain adds past midnight. */
export const clockMinutes = (time: string) => timeToMinutes(time.slice(0, 5));

/** What to say to a taxi driver, in the place's language, with the BCP 47 tag to set on it. */
export function driverLine(lang: string | null | undefined): { text: string; lang: string } {
  const base = lang?.split("-")[0];
  if (base === "ja") return { text: "ここまでお願いします。", lang: "ja" };
  if (base === "ko") return { text: "여기로 가 주세요.", lang: "ko" };
  if (base === "zh") return { text: "请带我去这里。", lang: "zh-Hans" };
  return { text: "Please take me here.", lang: "en" };
}

/**
 * How many ems wide a line of a name may get, to show it as large as it goes: a short one on one line, a
 * longer one on up to three, never breaking a word in Latin or Hangul.
 */
export function driverEms(name: string): number {
  const width = (text: string) =>
    Array.from(text).reduce(
      (sum, c) => sum + (/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uff00-\uff60]/.test(c) ? 1 : 0.62),
      0,
    );
  const words = name.split(/\s+/);
  // Chinese and Japanese may break anywhere.
  const longest = Math.max(...words.map((w) => (/[\u3040-\u30ff\u4e00-\u9fff]/.test(w) ? 1 : width(w))));
  const all = width(name);
  return Math.round(Math.max(all <= 6 ? all : (all / 3) * 1.15, longest, 1) * 100) / 100;
}
