// Calendar dates are "YYYY-MM-DD" and clock times "HH:MM", both local. Arithmetic runs in UTC so
// daylight-saving changes never shift a date.

const DAY_MS = 86_400_000;

function toUtcMs(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

export function addDays(date: string, days: number): string {
  return new Date(toUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

/** Every date from `start` to `end`, both included. */
export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "5 Oct": a date in a message, where the year goes without saying. */
export function dayMonth(date: string): string {
  return `${+date.slice(8, 10)} ${MONTHS[+date.slice(5, 7) - 1]}`;
}

const LONG_MONTHS = [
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
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "5 October": a date in a To-do or on a button, where there is room for the month. */
export function longDayMonth(date: string): string {
  return `${+date.slice(8, 10)} ${LONG_MONTHS[+date.slice(5, 7) - 1]}`;
}

/** "Tue 5 October" */
export function weekdayDate(date: string): string {
  return `${WEEKDAYS[new Date(toUtcMs(date)).getUTCDay()]} ${longDayMonth(date)}`;
}

/** "19–25 April", or "28 April – 2 May" across months. */
export function dateSpan(from: string, to: string): string {
  if (from === to) return longDayMonth(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${+from.slice(8, 10)}–${longDayMonth(to)}`;
  return `${longDayMonth(from)} – ${longDayMonth(to)}`;
}

/** Dates in order with neighbours joined: "3–4 April, 9 April". */
export function dateRuns(dates: readonly string[]): string {
  const runs: [string, string][] = [];
  for (const date of dates) {
    const last = runs.at(-1);
    if (last && addDays(last[1], 1) === date) last[1] = date;
    else runs.push([date, date]);
  }
  return runs.map(([from, to]) => dateSpan(from, to)).join(", ");
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h! * 60 + m!;
}

/** Minutes since midnight as "HH:MM"; past midnight gets "+1" (or "+2"…). */
export function minutesToTime(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const rest = minutes - days * 1440;
  const hhmm = `${String(Math.floor(rest / 60)).padStart(2, "0")}:${String(rest % 60).padStart(2, "0")}`;
  return days > 0 ? `${hhmm}+${days}` : hhmm;
}

/** The UTC instant (ms) of a local date and time in an IANA time zone. */
export function zonedToUtc(date: string, time: string, timeZone: string): number {
  const naive = toUtcMs(date) + timeToMinutes(time) * 60_000;
  // The zone's offset at the naive instant; a second pass corrects it across a DST change.
  const once = naive - zoneOffsetMs(naive, timeZone);
  return naive - zoneOffsetMs(once, timeZone);
}

function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcMs);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}
