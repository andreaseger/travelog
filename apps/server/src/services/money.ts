import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { onRoute } from "@travelog/domain/rules";
import { and, between, eq, inArray, ne } from "drizzle-orm";
import type { RatesProvider } from "../integrations/types.ts";
import type { Ctx } from "./core.ts";
import { loadRoute } from "./trips.ts";

// Prices are converted to EUR at the rate of the date they apply to (spec §2). Dates in the future
// use today's rate; rates are cached in `exchange_rate`, one row per date and currency.

export type Price = { amount: number; currency: string; date: string };
export type MissingRate = { currency: string; date: string };
export type EurTotal = { eur: number; missingRates: MissingRate[] };

/** Fraction digits of a currency (JPY and KRW 0, EUR 2); null for an unknown code. */
export function minorDigits(currency: string): number | null {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits!;
  } catch {
    return null;
  }
}

const today = (now: Date) => now.toISOString().slice(0, 10);

/** A rate that couldn't be fetched isn't asked again for a while, so the overview stays fast. */
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const lastAsked = new WeakMap<Db, Map<string, number>>();

/** Cached rates, with missing ones fetched first (waiting at most `timeoutMs`). */
async function ratesFor(
  db: Db,
  provider: RatesProvider | null,
  wanted: { date: string; currency: string }[],
  timeoutMs: number,
  now: Date,
): Promise<Map<string, number>> {
  const key = (date: string, currency: string) => `${date}|${currency}`;
  const read = () => {
    const dates = [...new Set(wanted.map((w) => w.date))];
    const rows = dates.length
      ? db.select().from(schema.exchangeRate).where(inArray(schema.exchangeRate.date, dates)).all()
      : [];
    return new Map(rows.map((r) => [key(r.date, r.currency), r.rate]));
  };
  let cached = read();
  const asked = lastAsked.get(db) ?? new Map<string, number>();
  lastAsked.set(db, asked);
  const missing = wanted.filter((w) => {
    const k = key(w.date, w.currency);
    return !cached.has(k) && now.getTime() - (asked.get(k) ?? 0) > RETRY_AFTER_MS;
  });
  if (missing.length === 0 || !provider) return cached;
  for (const m of missing) asked.set(key(m.date, m.currency), now.getTime());

  const byDate = new Map<string, string[]>();
  for (const m of missing) byDate.set(m.date, [...new Set([...(byDate.get(m.date) ?? []), m.currency])]);
  const fetchedAt = now.toISOString();
  const fetchAll = Promise.all(
    [...byDate].map(async ([date, currencies]) => {
      try {
        const rates = await provider.eurRates(date, currencies);
        const rows = Object.entries(rates).map(([currency, r]) => ({
          date,
          currency,
          rate: r.rate,
          rateDate: r.date,
          fetchedAt,
        }));
        if (rows.length) db.insert(schema.exchangeRate).values(rows).onConflictDoNothing().run();
      } catch (err) {
        console.error(`Exchange rates for ${date}: ${(err as Error).message}`);
      }
    }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([fetchAll, new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
  cached = read();
  return cached;
}

/**
 * Sums prices in EUR minor units (cents). A price whose rate is unknown is left out of the sum
 * and listed in `missingRates`, so the UI can say the total is incomplete.
 */
export async function sumInEur(
  db: Db,
  provider: RatesProvider | null,
  prices: Price[],
  options: { now?: Date; timeoutMs?: number } = {},
): Promise<EurTotal> {
  const now = options.now ?? new Date();
  const latest = today(now);
  const atDate = (p: Price) => ({ ...p, rateDate: p.date > latest ? latest : p.date });
  const dated = prices.map(atDate);
  const foreign = dated.filter((p) => p.currency !== "EUR");
  const rates = await ratesFor(
    db,
    provider,
    foreign.map((p) => ({ date: p.rateDate, currency: p.currency })),
    options.timeoutMs ?? 2000,
    now,
  );

  let cents = 0;
  const missing = new Map<string, MissingRate>();
  for (const p of dated) {
    const digits = minorDigits(p.currency);
    const rate = p.currency === "EUR" ? 1 : rates.get(`${p.rateDate}|${p.currency}`);
    if (digits === null || !rate) {
      missing.set(`${p.currency}|${p.date}`, { currency: p.currency, date: p.date });
      continue;
    }
    cents += ((p.amount / 10 ** digits) * 100) / rate;
  }
  return {
    eur: Math.round(cents),
    missingRates: [...missing.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency),
    ),
  };
}

/**
 * Every price of a Trip with the date it applies to: Stays (check-in date) unless cancelled, the
 * selected Leg Options of the Legs on the route, one for each ride or several (their first departure), and Visits on the Trip's
 * dates unless skipped. A price without a currency is in the Trip's currency.
 */
export function tripPrices(ctx: Ctx, tripId: string): Price[] {
  const route = loadRoute(ctx.db, tripId);
  const fallback = route.trip.currency;
  const prices: Price[] = [];
  const add = (amount: number | null, currency: string | null, date: string) => {
    if (amount != null && amount !== 0) prices.push({ amount, currency: currency ?? fallback, date });
  };

  for (const stay of route.stays) {
    if (stay.bookingStatus !== "cancelled") add(stay.price, stay.currency, stay.checkInDate);
  }
  for (const leg of route.legs.filter(onRoute(route.stops))) {
    for (const option of route.options.filter((o) => leg.optionIds.includes(o.id))) {
      const firstSegment = route.segments
        .filter((s) => s.legOptionId === option.id)
        .sort((a, b) => a.departDate.localeCompare(b.departDate))[0];
      const fromStop = route.stops.find((s) => s.id === leg.fromStopId);
      add(
        option.price,
        option.currency,
        firstSegment?.departDate ?? fromStop?.departDate ?? route.trip.startDate,
      );
    }
  }
  const visits = ctx.db
    .select({
      price: schema.planEntry.price,
      currency: schema.planEntry.currency,
      date: schema.planEntry.date,
    })
    .from(schema.planEntry)
    .where(
      and(
        eq(schema.planEntry.tripId, tripId),
        ne(schema.planEntry.status, "skipped"),
        between(schema.planEntry.date, route.trip.startDate, route.trip.endDate),
      ),
    )
    .all();
  for (const v of visits) add(v.price, v.currency, v.date);
  return prices;
}

/** The Trip total in EUR, for the overview. */
export function tripTotals(ctx: Ctx, provider: RatesProvider | null, tripId: string, timeoutMs?: number) {
  return sumInEur(ctx.db, provider, tripPrices(ctx, tripId), { timeoutMs });
}
