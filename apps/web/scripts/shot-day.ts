// Screenshots of the Day Plan screens with the demo Trip, against a server started with E2E=1
// (e.g. the e2e server: BASE_URL=http://localhost:3100). Signs a fresh user in, seeds the demo
// Trip, then shoots each path with TRIP, TODAY, TOMORROW and DAY<n> (Day n's date) replaced:
//   BASE_URL=http://localhost:3100 bun apps/web/scripts/shot-day.ts /trips/TRIP/today /trips/TRIP/days/TODAY
// Saves desktop (1440×900) and phone (Pixel 7) PNGs to .data/shots/. DARK=1, FULL=1 as in shot.ts.
// ACT="click:Show driver" clicks a button by its accessible name before the shot.
import { mkdirSync } from "node:fs";
import { chromium, devices } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:3100";
const out = new URL("../../../.data/shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const paths = process.argv.slice(2);
const dark = !!process.env.DARK;

const browser = await chromium.launch();
for (const [label, opts] of [
  ["desktop", { viewport: { width: 1440, height: 900 } }],
  ["phone", devices["Pixel 7"]],
] as const) {
  const context = await browser.newContext({ ...opts, colorScheme: dark ? "dark" : "light", baseURL: base });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`[${label}] page error:`, e.message));
  const login = await page.request.post("/api/test/login", {
    data: { email: `shot-${crypto.randomUUID()}@example.com`, name: "Shot" },
  });
  if (!login.ok()) throw new Error(`login failed: ${login.status()} (is the server running with E2E=1?)`);
  const seed = (await (await page.request.post("/api/test/seed")).json()) as {
    tripId: string;
    today: string;
  };
  /** The demo Trip's today is Day 21. */
  const dayDate = (n: number) => {
    const d = new Date(`${seed.today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n - 21);
    return d.toISOString().slice(0, 10);
  };
  for (const raw of paths) {
    const path = raw
      .replace("TRIP", seed.tripId)
      .replace("TOMORROW", dayDate(22))
      .replace(/DAY(\d+)/, (_, n: string) => dayDate(Number(n)))
      .replace("TODAY", seed.today);
    await page.goto(path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const act = process.env.ACT;
    if (act?.startsWith("click:")) {
      const button = page.getByRole("button", { name: act.slice(6) }).first();
      await button
        .click({ timeout: 3000 })
        .catch(() => console.warn(`[${label}] no "${act.slice(6)}" button`));
      await page.waitForTimeout(300);
    }
    const name = raw.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root";
    const file = `${out}day-${name}${act ? "-act" : ""}${dark ? "-dark" : ""}-${label}.png`;
    await page.screenshot({ path: file, fullPage: !!process.env.FULL });
    console.log(file);
  }
  await context.close();
}
await browser.close();
