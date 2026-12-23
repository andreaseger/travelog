import { daysBetween, minutesToTime, timeToMinutes } from "./dates.ts";

export type TimingItem = {
  key: string;
  /** Minutes of the Hop leading to this item. */
  hopMinutes: number;
  /** Minutes spent here: a Visit's duration, a Segment's ride, 0 for check-in and notes. */
  durationMinutes: number;
  /** Anchor: a fixed start "HH:MM". Arriving early means waiting; arriving late is a warning. */
  anchor?: string | null;
  /** A latest arrival "HH:MM", such as check-out: no waiting, but arriving later is a warning. */
  deadline?: string | null;
};

export type TimedItem = {
  key: string;
  arriveMinutes: number;
  leaveMinutes: number;
  /** "HH:MM", with "+1" once past midnight. */
  arrive: string;
  leave: string;
};

export type TimingWarning =
  | { kind: "lateForAnchor"; key: string; minutes: number }
  | { kind: "pastDeadline"; key: string; minutes: number }
  | { kind: "pastDayEnd"; minutes: number };

/** A clock time read near `clock`: more than 12 hours earlier means the next day ("00:30" after 23:00). */
function minutesNear(time: string, clock: number): number {
  let minutes = timeToMinutes(time);
  while (minutes < clock - 720) minutes += 1440;
  return minutes;
}

/**
 * Estimated arrival and leave times along a Day Plan. Anchors are fixed: they push everything after
 * them. Arriving after one is a warning; the Anchor still shows its own time, but the day goes on
 * from the late arrival, so a later miss shows too.
 */
export function computeTimes(input: { start: string; end?: string | null; items: readonly TimingItem[] }): {
  items: TimedItem[];
  warnings: TimingWarning[];
} {
  const warnings: TimingWarning[] = [];
  const start = timeToMinutes(input.start);
  let clock = start;
  const items = input.items.map((item, i) => {
    let arrive = i === 0 ? clock : clock + item.hopMinutes;
    let ready = arrive;
    if (item.anchor) {
      const anchor = minutesNear(item.anchor, arrive);
      if (arrive > anchor) warnings.push({ kind: "lateForAnchor", key: item.key, minutes: arrive - anchor });
      ready = Math.max(arrive, anchor);
      arrive = anchor;
    }
    if (item.deadline) {
      const deadline = minutesNear(item.deadline, arrive);
      if (arrive > deadline)
        warnings.push({ kind: "pastDeadline", key: item.key, minutes: arrive - deadline });
    }
    const leave = ready + item.durationMinutes;
    clock = leave;
    return {
      key: item.key,
      arriveMinutes: arrive,
      leaveMinutes: leave,
      arrive: minutesToTime(arrive),
      leave: minutesToTime(leave),
    };
  });
  const last = items.at(-1);
  if (input.end && last) {
    // An end before the start ("01:00" for a 09:00 start) is past midnight.
    const end = timeToMinutes(input.end) + (timeToMinutes(input.end) < start ? 1440 : 0);
    if (last.leaveMinutes > end) warnings.push({ kind: "pastDayEnd", minutes: last.leaveMinutes - end });
  }
  return { items, warnings };
}

/**
 * The latest start that still makes the day's first Anchor and every deadline before it, working
 * back through the Hops and durations; null when the day has neither.
 */
export function latestStart(items: readonly TimingItem[]): number | null {
  let latest: number | null = null;
  let offset = 0;
  for (const [i, item] of items.entries()) {
    if (i > 0) offset += item.hopMinutes;
    if (item.deadline) latest = Math.min(latest ?? Infinity, timeToMinutes(item.deadline) - offset);
    if (item.anchor) return Math.min(latest ?? Infinity, timeToMinutes(item.anchor) - offset);
    offset += item.durationMinutes;
  }
  return latest;
}

/** Clock minutes from a Segment's local departure to its local arrival, so later times stay local. */
export function segmentClockMinutes(segment: {
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
}): number {
  return (
    daysBetween(segment.departDate, segment.arriveDate) * 1440 +
    timeToMinutes(segment.arriveTime) -
    timeToMinutes(segment.departTime)
  );
}
