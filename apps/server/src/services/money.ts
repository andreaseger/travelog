import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { convertMoney, currencyOfCountry, onRoute } from "@travelog/domain/rules";
import { and, asc, between, eq, inArray, ne } from "drizzle-orm";
import type { RatesProvider } from "../integrations/types.ts";
import type { Ctx } from "./core.ts";
import { getTrip, loadRoute } from "./trips.ts";

// Prices are converted to the totals' currency at the rate of the date they apply to (spec §2).
// Dates in the future use today's rate; rates are against the euro and cached in `exchange_rate`,
// one row per date and currency.

export type Price = { amount: number; currency: string; date: string };
export type MissingRate = { currency: string; date: string };
export type Total = { amount: number; currency: string; missingRates: MissingRate[] };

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
 * Sums prices in `currency`, in its minor units. A price whose rate is unknown is left out of the
 * sum, and what is missing listed in `missingRates`, so the UI can say the total is incomplete.
 */
export async function sumPrices(
  db: Db,
  provider: RatesProvider | null,
  prices: Price[],
  options: { currency: string; now?: Date; timeoutMs?: number },
): Promise<Total> {
  const { currency } = options;
  const now = options.now ?? new Date();
  const latest = today(now);
  const dated = prices.map((p) => ({ ...p, rateDate: p.date > latest ? latest : p.date }));
  /** The rates one price needs: none in the totals' own currency. */
  const needs = (p: Price) =>
    p.currency === currency ? [] : [p.currency, currency].filter((c) => c !== "EUR");
  const rates = await ratesFor(
    db,
    provider,
    dated.flatMap((p) => needs(p).map((c) => ({ date: p.rateDate, currency: c }))),
    options.timeoutMs ?? 2000,
    now,
  );

  let sum = 0;
  const missing = new Map<string, MissingRate>();
  for (const p of dated) {
    const rateOf = (c: string) => rates.get(`${p.rateDate}|${c}`);
    const amount = convertMoney(p.amount, p.currency, currency, rateOf);
    if (amount !== null) sum += amount;
    else
      for (const c of needs(p).filter((c) => !rateOf(c)))
        missing.set(`${c}|${p.date}`, { currency: c, date: p.date });
  }
  return {
    amount: Math.round(sum),
    currency,
    missingRates: [...missing.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency),
    ),
  };
}

/** The currencies the ECB publishes: asked for in one go. */
const COMMON =
  "AUD BRL CAD CHF CNY CZK DKK GBP HKD HUF IDR ILS INR ISK JPY KRW MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR";

/**
 * The latest known rate of each currency, for showing about what a price is. `others` are the
 * currencies in use that the ECB doesn't publish; each is asked for on its own, so one the source
 * doesn't know costs only itself.
 */
export async function latestRates(
  db: Db,
  provider: RatesProvider | null,
  others: readonly string[],
  now = new Date(),
): Promise<Record<string, number>> {
  const date = today(now);
  const common = COMMON.split(" ");
  const wanted = [common, ...others.filter((c) => c !== "EUR" && !common.includes(c)).map((c) => [c])];
  await Promise.all(
    wanted.map((list) =>
      ratesFor(
        db,
        provider,
        list.map((currency) => ({ date, currency })),
        2000,
        now,
      ),
    ),
  );
  const rows = db.select().from(schema.exchangeRate).orderBy(asc(schema.exchangeRate.date)).all();
  return Object.fromEntries(rows.map((r) => [r.currency, r.rate]));
}

/** The currencies of the user's Trips: set for them, spent in them, or used in their countries. */
export function currenciesInUse(ctx: Ctx): string[] {
  const { userId } = ctx.principal;
  const mine = ctx.db
    .select({ tripId: schema.tripMember.tripId })
    .from(schema.tripMember)
    .where(eq(schema.tripMember.userId, userId))
    .all();
  const found = mine.flatMap(({ tripId }) => {
    const { trip, destinations, stays, options } = loadRoute(ctx.db, tripId);
    return [
      trip.currency,
      trip.totalsCurrency,
      ...destinations.flatMap((d) => [d.currency, d.countryCode && currencyOfCountry(d.countryCode)]),
      ...[...stays, ...options, ...tripPrices(ctx, tripId)].map((p) => p.currency),
    ];
  });
  return [...new Set(found.filter((c): c is string => !!c))];
}

/**
 * Every price of a Trip with the date it applies to: Stays (check-in date) unless cancelled, the
 * selected Leg Options of the Legs on the route, one for each ride or several (their first
 * departure), and Visits on the Trip's dates unless skipped.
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

/** The Trip total in the currency the Trip's totals are in, for the overview. */
export function tripTotals(ctx: Ctx, provider: RatesProvider | null, tripId: string, timeoutMs?: number) {
  const currency = getTrip(ctx.db, tripId).totalsCurrency;
  return sumPrices(ctx.db, provider, tripPrices(ctx, tripId), { currency, timeoutMs });
}
