import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { fakeRates } from "../src/integrations/fakes.ts";
import { sumPrices } from "../src/services/money.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

test("the overview's total sums Stays, selected Leg Options and Visits at their dates' rates", async () => {
  const rates = fakeRates({ KRW: 1500, JPY: 160 });
  const f = await routeFixture({ rates });
  const { call, base } = f;
  await call(OWNER, "PATCH", `${base}/stays/${f.seoulHotel.id}`, { price: 450_000, currency: "KRW" });
  await call(OWNER, "PATCH", `${base}/stays/${f.osakaHotel.id}`, { price: 36_000, currency: "JPY" });
  await call(OWNER, "PATCH", `${base}/leg-options/${f.ktx.id}`, { price: 59_800, currency: "KRW" });
  // Not counted: a cancelled Stay and an option that isn't selected.
  await call(OWNER, "POST", `${base}/stops/${f.busan.id}/stays`, {
    name: "Cancelled guesthouse",
    checkInDate: "2027-04-05",
    checkOutDate: "2027-04-07",
    bookingStatus: "cancelled",
    price: 99_000,
    currency: "KRW",
  });
  await call(OWNER, "POST", `${base}/legs/${f.ktxLeg.id}/options`, {
    title: "Bus",
    price: 30_000,
    currency: "KRW",
  });
  const idea = (await call(OWNER, "POST", `${base}/ideas`, { name: "Kaiyukan" })).body;
  const visit = (price: number, currency: string, extra = {}) =>
    call(OWNER, "POST", `${base}/days/2027-04-08/entries`, {
      kind: "visit",
      ideaId: idea.id,
      price,
      currency,
      ...extra,
    });
  await visit(1_500, "JPY");
  await visit(1_250, "EUR");
  await visit(900, "TWD");
  const skipped = (await visit(5_000, "JPY")).body;
  await call(OWNER, "PATCH", `${base}/entries/${skipped.id}`, { status: "skipped" });

  const overview = (await call(OWNER, "GET", base)).body;
  // 450 000 KRW + 59 800 KRW at 1500, 36 000 + 1 500 JPY at 160, plus €12.50; TWD has no rate.
  const cents = ((450_000 + 59_800) / 1500 + (36_000 + 1_500) / 160 + 12.5) * 100;
  expect(overview.totals).toEqual({
    amount: Math.round(cents),
    currency: "EUR",
    missingRates: [{ currency: "TWD", date: "2027-04-08" }],
  });
  // The Trip is in the future: today's rates are used, fetched in one request and cached.
  expect(rates.calls).toHaveLength(1);
  expect(rates.calls[0]!.date).toBe(new Date().toISOString().slice(0, 10));
  expect(
    f.db
      .select()
      .from(schema.exchangeRate)
      .all()
      .map((r) => r.currency)
      .sort(),
  ).toEqual(["JPY", "KRW"]);

  // Cached rates aren't fetched again, and a currency without a rate isn't retried right away.
  await call(OWNER, "GET", base);
  expect(rates.calls).toHaveLength(1);
});

test("past prices use their own date's rate; no provider means missing rates, never a wrong sum", async () => {
  const f = await routeFixture();
  const rates = fakeRates({ USD: 1.25 });
  const total = await sumPrices(
    f.db,
    rates,
    [
      { amount: 2_500, currency: "USD", date: "2024-01-13" },
      { amount: 1_000, currency: "EUR", date: "2024-01-13" },
    ],
    { currency: "EUR" },
  );
  expect(total).toEqual({ amount: 3_000, currency: "EUR", missingRates: [] });
  expect(rates.calls).toEqual([{ date: "2024-01-13", currencies: ["USD"] }]);

  expect(
    await sumPrices(f.db, null, [{ amount: 500, currency: "JPY", date: "2024-02-01" }], { currency: "EUR" }),
  ).toEqual({
    amount: 0,
    currency: "EUR",
    missingRates: [{ currency: "JPY", date: "2024-02-01" }],
  });
});

test("Visits on dates outside the Trip don't count in the total", async () => {
  const f = await routeFixture();
  const idea = (await f.call(OWNER, "POST", `${f.base}/ideas`, { name: "USJ" })).body;
  await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-11" });
  await f.call(OWNER, "POST", `${f.base}/days/2027-04-11/entries`, {
    kind: "visit",
    ideaId: idea.id,
    price: 9_000,
    currency: "EUR",
  });
  expect((await f.call(OWNER, "GET", f.base)).body.totals.amount).toBe(9_000);
  // Back home a day earlier: the Visit is kept, but no longer part of the Trip.
  await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-10" });
  expect((await f.call(OWNER, "GET", f.base)).body.totals.amount).toBe(0);
});

test("the Trip's totals can be in another currency; a price in that one needs no rate", async () => {
  const rates = fakeRates({ JPY: 160, KRW: 1500 });
  const f = await routeFixture({ rates });
  const { call, base } = f;
  await call(OWNER, "PATCH", `${base}/stays/${f.osakaHotel.id}`, { price: 36_000, currency: "JPY" });
  await call(OWNER, "PATCH", `${base}/stays/${f.seoulHotel.id}`, { price: 10_000, currency: "EUR" });
  await call(OWNER, "PATCH", `${base}/leg-options/${f.ktx.id}`, { price: 15_000, currency: "KRW" });
  await call(OWNER, "PATCH", base, { totalsCurrency: "JPY" });
  // ¥36 000 as it is, €100 at 160, ₩15 000 through the euro.
  expect((await call(OWNER, "GET", base)).body.totals).toEqual({
    amount: 36_000 + 16_000 + 1_600,
    currency: "JPY",
    missingRates: [],
  });
  // Without a rate for the totals' currency itself, that is what's missing.
  await call(OWNER, "PATCH", base, { totalsCurrency: "TWD" });
  const { totals } = (await call(OWNER, "GET", base)).body;
  expect(totals.amount).toBe(0);
  expect(new Set(totals.missingRates.map((m: { currency: string }) => m.currency))).toEqual(new Set(["TWD"]));
});

test("the latest known rates are kept, so a price converts when the source doesn't answer", async () => {
  const f = await routeFixture({ rates: fakeRates({ JPY: 160, TWD: 35 }) });
  f.db
    .insert(schema.exchangeRate)
    .values([
      { date: "2024-01-01", currency: "CHF", rate: 0.9, rateDate: "2024-01-01", fetchedAt: "" },
      { date: "2025-01-01", currency: "CHF", rate: 0.95, rateDate: "2025-01-01", fetchedAt: "" },
    ])
    .run();
  await f.call(OWNER, "PATCH", f.base, { currency: "TWD" });
  expect((await f.call(OWNER, "GET", "/rates")).body.perEuro).toEqual({ CHF: 0.95, JPY: 160, TWD: 35 });
});
