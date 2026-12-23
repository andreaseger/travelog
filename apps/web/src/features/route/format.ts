// Formatting for the Route screens, following the design language: 24-hour clock, durations as
// "2 h 35" or "35 min", dates as "Tue 21 Apr", local currency in its own minor units.

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

const utc = (date: string) =>
  new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));

/** "Tue 21 Apr" */
export function formatDate(date: string): string {
  const d = utc(date);
  return `${weekdays[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

/** "21 Apr" */
export function formatShortDate(date: string): string {
  const d = utc(date);
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

/** "19 – 26 Apr", "28 Apr – 3 May". */
export function formatDateRange(from: string, to: string): string {
  const end = formatShortDate(to);
  const start = from.slice(0, 7) === to.slice(0, 7) ? String(utc(from).getUTCDate()) : formatShortDate(from);
  return `${start} – ${end}`.replaceAll(" ", "\u00a0");
}

/** "21 Apr 2027" */
export function formatLongDate(date: string): string {
  return `${formatShortDate(date)} ${date.slice(0, 4)}`;
}

/** "2 h 35", "2 h", or "35 min" under an hour, with no-break spaces so it never wraps apart. */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}\u00a0min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}\u00a0h\u00a0${String(rest).padStart(2, "0")}` : `${h}\u00a0h`;
}

/** "1 night", "47 nights": a no-break space keeps the number with its word. */
export const plural = (n: number, word: string, many = `${word}s`) => `${n}\u00a0${n === 1 ? word : many}`;

/** How many minor units a currency has: 2 for EUR, 0 for KRW and JPY. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits!;
  } catch {
    return 2;
  }
}

/** "₩59,800", "€912" or "€41.50", from integer minor units. */
export function formatMoney(minor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const value = minor / 10 ** digits;
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

/** A typed amount ("41.50") in a currency's minor units, or null when it isn't a number. */
export function parseMoney(text: string, currency: string): number | null {
  const cleaned = text.replace(/[\s,]/g, "");
  if (cleaned === "" || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 10 ** currencyDigits(currency));
}

/** Minor units back to the text a user would type: 4150 EUR → "41.50", 59800 KRW → "59800". */
export function moneyInput(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return "";
  const digits = currencyDigits(currency);
  return (minor / 10 ** digits).toFixed(digits);
}
