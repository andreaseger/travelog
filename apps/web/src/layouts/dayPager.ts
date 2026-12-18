/** Dates are `YYYY-MM-DD`; all arithmetic is on calendar dates, so time zones don't matter. */
const toUtc = (date: string) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * 86_400_000);
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type PagerDay = {
  date: string;
  /** "Today", "Tomorrow" or the weekday: "Thu". */
  label: string;
  /** Day of the month: "23". */
  dayOfMonth: string;
  /** The Trip's day number, counted from 1. */
  tripDay: number;
  /** Full name for screen readers: "Day 23 · Thu 23 Apr". */
  name: string;
};

/**
 * The few days the phone's day pager offers: Today, Tomorrow and the day after (or `count` days
 * from Today). Before the Trip it offers the first days, after it the last ones. A selected day
 * outside that window (picked from all days) takes the last slot, so the pager always shows it.
 */
export function pagerDays({
  days,
  today,
  selected,
  count = 3,
}: {
  /** Every date of the Trip, in order. */
  days: readonly string[];
  today: string;
  selected?: string;
  count?: number;
}): PagerDay[] {
  if (days.length === 0 || count < 1) return [];
  const todayIndex = days.indexOf(today);
  const start = todayIndex >= 0 ? todayIndex : today < days[0]! ? 0 : Math.max(0, days.length - count);
  const window = days.slice(start, start + count);
  if (selected && days.includes(selected) && !window.includes(selected)) {
    if (window.length === count) window.pop();
    window.push(selected);
    window.sort();
  }
  const tomorrow = addDays(today, 1);
  return window.map((date) => {
    const weekday = weekdays[new Date(toUtc(date)).getUTCDay()]!;
    const dayOfMonth = String(+date.slice(8, 10));
    const tripDay = days.indexOf(date) + 1;
    return {
      date,
      label: date === today ? "Today" : date === tomorrow ? "Tomorrow" : weekday,
      dayOfMonth,
      tripDay,
      name: `Day ${tripDay} · ${weekday} ${dayOfMonth} ${months[+date.slice(5, 7) - 1]}`,
    };
  });
}

/** Every date from `first` to `last`, inclusive. */
export function dateRange(first: string, last: string): string[] {
  const out: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
  return out;
}
