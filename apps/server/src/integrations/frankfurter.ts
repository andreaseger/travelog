import { fetchJson } from "./http.ts";
import type { EurRate, RatesProvider } from "./types.ts";

// Exchange rates from Frankfurter (https://frankfurter.dev): ECB reference rates, blended with other
// central banks for currencies the ECB doesn't publish (TWD, VND…). No key needed. v2 answers an
// array of { date, base, quote, rate } rows; rates exist for working days only, so we ask for the
// week up to the date and take the last rate on or before it.

const BASE = "https://api.frankfurter.dev/v2";
const LOOKBACK_DAYS = 7;

type Row = { date: string; base: string; quote: string; rate: number };

function minusDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function createFrankfurter(fetchFn: typeof fetch = fetch): RatesProvider {
  return {
    async eurRates(date, currencies) {
      const wanted = currencies.filter((c) => c !== "EUR");
      if (wanted.length === 0) return {};
      const query = new URLSearchParams({
        from: minusDays(date, LOOKBACK_DAYS),
        to: date,
        base: "EUR",
        quotes: wanted.join(","),
      });
      const rows = await fetchJson<Row[]>(fetchFn, "Frankfurter", `${BASE}/rates?${query}`);
      const out: Record<string, EurRate> = {};
      for (const row of rows) {
        if (row.date > date || !(row.rate > 0)) continue;
        const seen = out[row.quote];
        if (!seen || row.date > seen.date) out[row.quote] = { rate: row.rate, date: row.date };
      }
      return out;
    },
  };
}
