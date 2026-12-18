import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { fakeRates } from "../src/integrations/fakes.ts";
import { sumInEur } from "../src/services/money.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

test("the overview's EUR total sums Stays, selected Leg Options and Visits at their dates' rates", async () => {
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
  const idea = (await call(OWNER, "POST", `${base}/destinations/${f.osakaD.id}/ideas`, { name: "Kaiyukan" }))
    .body;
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
    eur: Math.round(cents),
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
  const total = await sumInEur(f.db, rates, [
    { amount: 2_500, currency: "USD", date: "2024-01-13" },
    { amount: 1_000, currency: "EUR", date: "2024-01-13" },
  ]);
  expect(total).toEqual({ eur: 3_000, missingRates: [] });
  expect(rates.calls).toEqual([{ date: "2024-01-13", currencies: ["USD"] }]);

  expect(await sumInEur(f.db, null, [{ amount: 500, currency: "JPY", date: "2024-02-01" }])).toEqual({
    eur: 0,
    missingRates: [{ currency: "JPY", date: "2024-02-01" }],
  });
});

test("Visits on dates outside the Trip don't count in the total", async () => {
  const f = await routeFixture();
  const idea = (await f.call(OWNER, "POST", `${f.base}/destinations/${f.osakaD.id}/ideas`, { name: "USJ" }))
    .body;
  await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-11" });
  await f.call(OWNER, "POST", `${f.base}/days/2027-04-11/entries`, {
    kind: "visit",
    ideaId: idea.id,
    price: 9_000,
    currency: "EUR",
  });
  expect((await f.call(OWNER, "GET", f.base)).body.totals.eur).toBe(9_000);
  // Back home a day earlier: the Visit is kept, but no longer part of the Trip.
  await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-10" });
  expect((await f.call(OWNER, "GET", f.base)).body.totals.eur).toBe(0);
});
