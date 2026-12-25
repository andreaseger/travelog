import {
  addDays,
  dateRange,
  daysBetween,
  type OpenDay,
  type OpenSpan,
  type OpenSpans,
  otherDaysText,
  type PlaceHours,
  weekdayIndex,
  weekText,
} from "@travelog/domain/rules";
import Holidays from "date-holidays";
import opening_hours, { type opening_hours_warning_type } from "opening_hours";
import type { OpeningHours } from "./types.ts";

// What a source says about opening hours → when a place is open on each day of a Trip. OpenStreetMap's
// syntax is read by opening_hours.js. It is strict here: a value it has to guess at is shown as written
// and counts as unknown, because a wrong "closed" costs more than none.

type Dates = { startDate: string; endDate: string };
const DAY = 1440;
/** A place open past midnight closes by then; what goes on for longer belongs to the new day. */
const NIGHT = 6 * 60;

/** What opening_hours.js may complain about while its reading is still the only one. */
const HARMLESS = new Set<opening_hours_warning_type>([
  "adding_0",
  "additional_rule_separator_not_used_after_time_wrapping_midnight",
  "additional_rule_which_evaluates_to_closed",
  "date_past",
  "date_range_past",
  "empty_comment",
  "hour_min_separator",
  "omit_ko",
  "please_use_ok_for_ko",
  "period_one",
  "period_one_year_plus",
  "public_holiday",
  "separator_for_readability",
  "strange_24_7",
  "without_minutes",
  "year_past",
]);
const OSM_WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const HOLIDAY_RULE = /\bPH\b/gi;
const saysHolidays = (value: string) => value.search(HOLIDAY_RULE) >= 0;

/** The hours of a place on the days of a Trip, or null when its source has none. */
export function placeHours(
  source: OpeningHours | null,
  place: { countryCode: string | null; checked: string },
  trip: Dates,
): PlaceHours | null {
  const text = source?.weekdayDescriptions ?? [];
  if (!source || (text.length === 0 && source.periods.length === 0)) return null;
  // A week at least, so that every weekday has its usual hours.
  const last = [trip.endDate, addDays(trip.startDate, 6)].sort().at(-1)!;
  const later = dateRange(addDays(last, 1), addDays(last, 28));
  const dates = dateRange(trip.startDate, last);
  const holidays = holidaysOf(place.countryCode, [...dates, ...later]);
  // With hours of its own for public holidays, a weekday that is one each time doesn't tell its usual hours:
  // take the next that isn't.
  for (const weekday of saysHolidays(text.join("; ")) ? OSM_WEEKDAYS.keys() : []) {
    const isUsual = (d: string) => weekdayIndex(d) === weekday && !holidays.has(d);
    if (!dates.some(isUsual)) dates.push(...later.filter(isUsual).slice(0, 1));
  }
  const days = source.periods.length ? googleDays(source, dates, holidays) : osmDays(text, dates, holidays);
  if (!days || days.every((d) => d.open === null))
    return { week: null, days: [], text, checked: place.checked };
  const week = usualWeek(days, holidays);
  const other = days.filter(
    (d) => d.date <= trip.endDate && (d.holiday || !same(d.open, week[weekdayIndex(d.date)]!)),
  );
  // "18:00+; PH off" says more than "Every day unknown".
  const readable = week.some((open) => open) ? [...weekText(week), ...otherDaysText(other)] : text;
  return { week, days: other, text: readable, checked: place.checked };
}

type Dated = OpenDay & { date: string };
const same = (a: OpenSpans, b: OpenSpans) => JSON.stringify(a) === JSON.stringify(b);

/** For each weekday what holds on most of the dates; public holidays only count when there is no other. */
function usualWeek(days: readonly Dated[], holidays: ReadonlySet<string>): OpenSpans[] {
  return OSM_WEEKDAYS.map((_, weekday) => {
    const all = days.filter((d) => weekdayIndex(d.date) === weekday);
    const plain = all.filter((d) => !holidays.has(d.date));
    const counts = new Map<string, number>();
    for (const { open } of plain.length ? plain : all) {
      const key = JSON.stringify(open);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const [usual] = [...counts].sort((a, b) => b[1] - a[1]);
    return JSON.parse(usual![0]) as OpenSpans;
  });
}

/** Google's usual week. It says nothing about public holidays. */
function googleDays({ periods }: OpeningHours, dates: string[], holidays: ReadonlySet<string>): Dated[] {
  // One that never closes is a single period without an end.
  const always = periods.length === 1 && !periods[0]!.close;
  // From Sunday, as Google counts them.
  const week = OSM_WEEKDAYS.map((): OpenSpan[] => (always ? [[0, DAY]] : []));
  const unknown = new Set<number>();
  for (const { open: start, close: end } of always ? [] : periods) {
    if (!end) {
      unknown.add(start.day);
      continue;
    }
    let from = start.hour * 60 + start.minute;
    let to = end.hour * 60 + end.minute + ((end.day - start.day + 7) % 7) * DAY;
    if (to <= from) to += 7 * DAY;
    // One period can go on for days: all but a late evening counts for each of them.
    let day = start.day;
    for (; to > DAY && !(from > 0 && to <= DAY + NIGHT); to -= DAY, from = 0, day = (day + 1) % 7)
      week[day]!.push([from, DAY]);
    week[day]!.push([from, to]);
  }
  for (const open of week) open.sort((a, b) => a[0] - b[0]);
  return dates.map((date) => {
    const weekday = (weekdayIndex(date) + 1) % 7;
    return { date, open: unknown.has(weekday) ? null : week[weekday]!, holiday: holidays.has(date) };
  });
}

/** OpenStreetMap's rules; null when they can't be understood without guessing. */
function osmDays(rules: string[], dates: string[], holidays: ReadonlySet<string>): Dated[] | null {
  const value = rules.join("; ");
  // School holidays differ by region, and nobody publishes them for most countries.
  if (/\bSH\b/.test(value)) return null;
  const hasHolidays = saysHolidays(value);
  // The library knows the public holidays of a few countries only. "PH" is read as the weekday of the
  // date when that is a holiday, else as a weekday that neither it nor the next day is.
  const parsed = new Map<number, opening_hours>();
  const rulesFor = (date: string) => {
    const weekday = weekdayIndex(date);
    const as = !hasHolidays ? 0 : holidays.has(date) ? weekday : (weekday + 3) % 7;
    let hours = parsed.get(as);
    if (!hours) {
      hours = new opening_hours(value.replace(HOLIDAY_RULE, OSM_WEEKDAYS[as]!));
      if (hours.getStructuredWarnings().some((w) => !HARMLESS.has(w.type))) throw new Error("Ambiguous");
      parsed.set(as, hours);
    }
    return hours;
  };
  const varies = /\b(sunrise|sunset|dawn|dusk)\b/i.test(value);
  try {
    const days = dates.map((date) => {
      const open = spansOn(rulesFor(date), date);
      return {
        date,
        // Times by the sun are different every day and place: open, but nobody says when.
        open: varies && open?.length ? null : open,
        holiday: holidays.has(date) && !hasHolidays,
      };
    });
    // "Mo off" means open on the other days, though it doesn't say so; only a season may be over.
    const isClosed = days.every((d) => d.open?.length === 0);
    return isClosed && !rulesFor(dates[0]!).getNextChange(midnight(dates[0]!)) ? null : days;
  } catch {
    return null;
  }
}

/** The library works in the server's own zone, so its dates are only ever read and written in that. */
const midnight = (day: string) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));

/** When it opens on a date. One that is open past midnight does so on the day it opened. */
function spansOn(hours: opening_hours, date: string): OpenSpans {
  const minutesOf = (time: Date) => {
    const day = [time.getFullYear(), time.getMonth() + 1, time.getDate()];
    const iso = day.map((n) => String(n).padStart(2, "0")).join("-");
    return daysBetween(date, iso) * DAY + time.getHours() * 60 + time.getMinutes();
  };
  const spans: OpenSpan[] = [];
  const around = hours.getOpenIntervals(midnight(addDays(date, -1)), midnight(addDays(date, 2)));
  for (const [start, end, unknown] of around) {
    const [from, to] = [minutesOf(start), minutesOf(end)];
    if (to <= 0 || from >= DAY) continue;
    const isFromLastNight = from > -DAY && from < 0 && to <= NIGHT;
    if (isFromLastNight) continue;
    if (unknown) return null;
    const goesOnAtNight = from > 0 && to <= DAY + NIGHT;
    spans.push([Math.max(0, from), goesOnAtNight ? to : Math.min(to, DAY)]);
  }
  return spans;
}

const calendars = new Map<string, Holidays>();
const years = new Map<string, ReadonlySet<string>>();

/** The public holidays of a country among these dates; none when it isn't known. */
function holidaysOf(countryCode: string | null, dates: readonly string[]): ReadonlySet<string> {
  if (!countryCode) return new Set();
  const all = [...new Set(dates.map((d) => d.slice(0, 4)))].map((year) => {
    const key = `${countryCode}|${year}`;
    let found = years.get(key);
    if (!found) {
      let calendar = calendars.get(countryCode);
      if (!calendar) calendars.set(countryCode, (calendar = new Holidays(countryCode)));
      found = new Set(
        (calendar.getHolidays(+year) || [])
          .filter((h) => h.type === "public" || h.type === "bank")
          // Half a day is mostly for a part of the people, such as Youth Day in China, or an afternoon off
          // before a holiday: neither closes a place all day.
          .filter((h) => h.end.getTime() - h.start.getTime() > 12 * 3_600_000)
          .flatMap((h) => {
            const first = h.date.slice(0, 10);
            const days = Math.round((h.end.getTime() - h.start.getTime()) / 86_400_000);
            return dateRange(first, addDays(first, Math.max(0, days - 1)));
          }),
      );
      years.set(key, found);
    }
    return found;
  });
  return new Set(dates.filter((d) => all.some((year) => year.has(d))));
}
