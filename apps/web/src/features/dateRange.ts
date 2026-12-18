// The range calendar's rules on plain `YYYY-MM-DD` dates. All arithmetic is in UTC (through the
// domain's date rules), so no time zone or daylight-saving change ever shifts a day.
import { addDays, daysBetween } from "@travelog/domain/rules";
import { formatDate, plural } from "./route/format.ts";

/** A range being picked: `end` is null after the first click. */
export type DateRange = { start: string | null; end: string | null };

/**
 * What a range counts: nights for Stops and Stays (the end is the departure, at least a day after
 * the start), days for a Trip (both ends included, so it may start and end on the same day).
 */
export type RangeUnit = "nights" | "days";

const minLength = (unit: RangeUnit) => (unit === "nights" ? 1 : 0);

/**
 * The range after picking `date`: the first pick sets the start, a later one the end. A pick before
 * the start, or after a finished range, starts again from that day. A pick too close to the start
 * for the unit (the arrival day itself, for nights) changes nothing.
 */
export function pickDate(range: DateRange, date: string, unit: RangeUnit): DateRange {
  if (!range.start || range.end || date < range.start) return { start: date, end: null };
  if (daysBetween(range.start, date) < minLength(unit)) return range;
  return { start: range.start, end: date };
}

/** The range that picking `date` would finish, shown while hovering or focusing it; else null. */
export function previewEnd(range: DateRange, date: string | null, unit: RangeUnit): string | null {
  if (!date || !range.start || range.end) return null;
  return daysBetween(range.start, date) >= minLength(unit) ? date : null;
}

/** Nights (end − start) or days (both included). */
export function rangeLength(start: string, end: string, unit: RangeUnit): number {
  return daysBetween(start, end) + (unit === "days" ? 1 : 0);
}

/**
 * The line under the calendar: "Fri 28 Aug → Mon 31 Aug · 3 nights" once both ends are picked,
 * else what to pick next.
 */
export function rangeSummary(
  range: DateRange,
  unit: RangeUnit,
  prompts: { start: string; end: string },
): string {
  if (!range.start) return prompts.start;
  if (!range.end) return `${formatDate(range.start)} → ${prompts.end}`;
  const word = unit === "nights" ? "night" : "day";
  return `${formatDate(range.start)} → ${formatDate(range.end)} · ${plural(rangeLength(range.start, range.end, unit), word)}`;
}

/** "2027-08-01" for any day in August 2027. */
export const monthOf = (date: string) => `${date.slice(0, 7)}-01`;

/** The first of the month `n` months after (or before) the month of `date`. */
export function addMonths(date: string, n: number): string {
  const index = +date.slice(0, 4) * 12 + (+date.slice(5, 7) - 1) + n;
  const year = Math.floor(index / 12);
  return `${String(year).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

const daysInMonth = (month: string) => daysBetween(month, addMonths(month, 1));

/** The same day `n` months away, kept inside the month (31 Jan + 1 month is 28 or 29 Feb). */
export function shiftMonths(date: string, n: number): string {
  const month = addMonths(date, n);
  return addDays(month, Math.min(+date.slice(8, 10), daysInMonth(month)) - 1);
}

/** 0 for Sunday … 6 for Saturday. */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * The weeks of a month as rows of seven, starting on `weekStart` (0 = Sunday, 1 = Monday). Days of
 * the neighbouring months are null, so two months side by side never show a day twice.
 */
export function monthWeeks(month: string, weekStart: number): (string | null)[][] {
  const lead = (weekday(month) - weekStart + 7) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 0; day < daysInMonth(month); day++) cells.push(addDays(month, day));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** The first day of the week where the user is: Monday unless the locale says otherwise. */
export function localeWeekStart(locale = globalThis.navigator?.language): number {
  try {
    const info = new Intl.Locale(locale ?? "en-GB") as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const firstDay = (info.getWeekInfo?.() ?? info.weekInfo)?.firstDay;
    return firstDay ? firstDay % 7 : 1;
  } catch {
    return 1;
  }
}
