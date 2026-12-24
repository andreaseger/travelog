import { addDays, dateRuns, minutesToTime, weekdayDate } from "./dates.ts";

// Opening hours, as the server worked them out for the days of a Trip (services/place-hours.ts there).
// All times are local to the place. What isn't known stays unknown: it is never shown as open or closed,
// and never a problem. `nowText` and `hoursText` exist a second time in the Android app (rules/Hours.kt);
// apps/server/test/android-api/hours-now.json holds examples both are tested with.

/** From and to in minutes since midnight; past midnight `to` is more than 1440. All day is 0 to 1440. */
export type OpenSpan = [from: number, to: number];
/** When a place opens on one day, by the day it opens: none is closed, null is not known. */
export type OpenSpans = OpenSpan[] | null;

export type OpenDay = {
  open: OpenSpans;
  /** A public holiday the hours say nothing about: these are the usual ones, and they may not hold. */
  holiday: boolean;
};

export type PlaceHours = {
  /** The usual hours during the Trip, from Monday; null when what the source says can't be understood. */
  week: OpenSpans[] | null;
  /** The days of the Trip that differ from the usual ones. */
  days: (OpenDay & { date: string })[];
  /** To read: a line per run of weekdays, or the source's own words. */
  text: string[];
  /** The date they were looked up. */
  checked: string;
};

const DAY = 1440;
/** Before this, a place may still be open from the evening before. */
const NIGHT = 6 * 60;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PLURAL = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

/** 0 is Monday. */
export const weekdayIndex = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

export function hoursOn(hours: PlaceHours | null | undefined, date: string): OpenDay | null {
  if (!hours?.week) return null;
  const other = hours.days.find((d) => d.date === date);
  return other ?? { open: hours.week[weekdayIndex(date)] ?? null, holiday: false };
}

/** Closed all day, and certain: neither unknown nor a public holiday that may differ. */
export function isClosedOn(hours: PlaceHours | null | undefined, date: string): boolean {
  const day = hoursOn(hours, date);
  return !!day && !day.holiday && day.open?.length === 0;
}

const clock = (minutes: number) => (minutes === DAY ? "24:00" : minutesToTime(minutes % DAY));
const isAllDay = ([from, to]: OpenSpan) => from === 0 && to === DAY;

/** "09:00–12:00, 13:00–17:00", "closed", "open 24 hours" or "unknown". */
export function spansText(open: OpenSpans): string {
  if (!open) return "unknown";
  if (open.length === 0) return "closed";
  if (open.some(isAllDay)) return "open 24 hours";
  return open.map(([from, to]) => `${clock(from)}–${clock(to)}`).join(", ");
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The hours of one day: "09:00–17:00", "Closed", "Public holiday, usually closed", "Hours unknown". */
export function hoursText(hours: PlaceHours | null | undefined, date: string): string {
  const day = hoursOn(hours, date);
  if (!day?.open) return "Hours unknown";
  const text = spansText(day.open);
  return day.holiday ? `Public holiday, usually ${text}` : upper(text);
}

/** The hours of today, as they matter at `minutes` since midnight: "Open until 17:00", "Opens at 09:00". */
export function nowText(hours: PlaceHours | null | undefined, date: string, minutes: number): string {
  // Still open from last night.
  const yesterday = hoursOn(hours, addDays(date, -1));
  const late = !yesterday?.holiday && yesterday?.open?.find(([, to]) => minutes < to - DAY);
  if (late) return `Open until ${clock(late[1])}`;
  const today = hoursOn(hours, date);
  if (!today?.open || today.holiday) return hoursText(hours, date);
  if (today.open.length === 0) return "Closed today";
  if (today.open.some(isAllDay)) return "Open 24 hours";
  const now = today.open.find(([from, to]) => from <= minutes && minutes < to);
  const next = today.open.find(([from]) => from > minutes);
  // Through the night, and only closed in the morning.
  const tomorrow = now?.[1] === DAY ? hoursOn(hours, addDays(date, 1)) : null;
  const goesOn = !tomorrow?.holiday && tomorrow?.open?.find((span) => span[0] === 0 && !isAllDay(span));
  if (now) return `Open until ${clock((goesOn || now)[1])}${next ? `, again from ${clock(next[0])}` : ""}`;
  return next ? `Opens at ${clock(next[0])}` : `Closed since ${clock(today.open.at(-1)![1])}`;
}

/** The usual week: "Every day 09:00–17:00", or "Mon–Fri 09:00–17:00" and "Sat, Sun closed" by runs. */
export function weekText(week: readonly OpenSpans[]): string[] {
  const runs: { from: number; to: number; text: string }[] = [];
  week.forEach((open, i) => {
    const text = spansText(open);
    const last = runs.at(-1);
    if (last?.text === text) last.to = i;
    else runs.push({ from: i, to: i, text });
  });
  if (runs.length === 1) return [`Every day ${runs[0]!.text}`];
  return runs.map(({ from, to, text }) => {
    const days = from === to ? WEEKDAYS[from] : `${WEEKDAYS[from]}–${WEEKDAYS[to]}`;
    return `${days} ${text}`;
  });
}

/** The dates with other hours than the usual ones, in words. */
export const otherDaysText = (days: PlaceHours["days"]) => {
  const other = days.filter((d) => !d.holiday).map((d) => d.date);
  return other.length ? [`Other hours on ${dateRuns(other)}`] : [];
};

/**
 * Why a Visit doesn't fit the opening hours, or null. Only what is certain: a day that is closed, or for
 * a Visit with an Anchor that this time is outside the hours, or that a duration set on the Visit itself
 * goes past closing. The other times of a day are estimates, and what an Idea takes is a guess.
 */
export function hoursProblem(
  hours: PlaceHours | null | undefined,
  date: string,
  visit: {
    /** When it starts by its Anchor, since midnight of `date`; null without one. */
    anchorMinutes: number | null;
    /** Set on the Visit itself. */
    durationMin: number | null;
  },
): string | null {
  const day = hoursOn(hours, date);
  const at = visit.anchorMinutes;
  if (at === null) return isClosedOn(hours, date) ? closedText(hours!, date) : null;
  if (!day?.open || day.holiday) return null;

  // The spans of the days around it too: one may have begun the evening before, or go on after midnight.
  const near = [-1, 0, 1].map((offset) => ({ offset, day: hoursOn(hours, addDays(date, offset)) }));
  const sure = (offset: number) => {
    const other = near[offset + 1]!.day;
    return !!other?.open && !other.holiday;
  };
  const spans = near
    .flatMap(({ offset, day }) =>
      (day?.open ?? []).map(([from, to]): OpenSpan => [from + offset * DAY, to + offset * DAY]),
    )
    .sort((a, b) => a[0] - b[0]);
  const joined: OpenSpan[] = [];
  for (const [from, to] of spans) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  const span = joined.find(([from, to]) => from <= at && at < to);
  if (!span) {
    if ((at < NIGHT && !sure(-1)) || (at >= DAY && !sure(1))) return null;
    if (day.open.length === 0) return closedText(hours!, date);
    return `Closed at ${clock(at % DAY)}, open ${spansText(day.open)}`;
  }
  const end = at + (visit.durationMin ?? 0);
  if (end <= span[1] || (span[1] >= DAY && !sure(1))) return null;
  return `Closes at ${clock(span[1] % DAY || DAY)}, but the Visit goes on until ${clock(end % DAY || DAY)}`;
}

/** "Closed on Mondays", or with the date when that isn't so on each Monday of the Trip. */
function closedText(hours: PlaceHours, date: string) {
  const weekday = weekdayIndex(date);
  const other = hours.days.filter((d) => d.open?.length !== 0);
  if (!other.length && hours.week?.every((open) => open?.length === 0)) return "Closed every day";
  const isUsual = hours.week?.[weekday]?.length === 0 && !other.some((d) => weekdayIndex(d.date) === weekday);
  return `Closed on ${isUsual ? PLURAL[weekday] : weekdayDate(date)}`;
}
