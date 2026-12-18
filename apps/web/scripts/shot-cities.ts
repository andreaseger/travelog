// Screenshots of the open city suggestions on the e2e server (E2E=1): the New Trip form's Home
// field, and the New Stop form's Name field on a fresh Trip.
//   BASE_URL=http://localhost:3100 bun apps/web/scripts/shot-cities.ts [Portland] [osa]
// Saves desktop (1440×900) and phone (Pixel 7) PNGs to .data/shots/ (DARK=1 as in shot.ts).
import { mkdirSync } from "node:fs";
import { chromium, devices } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:3100";
const out = new URL("../../../.data/shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const [homeQuery = "Portland", stopQuery = "osa"] = process.argv.slice(2);
const dark = process.env.DARK ? "-dark" : "";

const browser = await chromium.launch();
for (const [label, opts] of [
  ["desktop", { viewport: { width: 1440, height: 900 } }],
  ["phone", devices["Pixel 7"]],
] as const) {
  const context = await browser.newContext({ ...opts, baseURL: base, colorScheme: dark ? "dark" : "light" });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`[${label}] page error:`, e.message));
  await page.request.post("/api/test/login", { data: { email: `shot-${crypto.randomUUID()}@example.com` } });

  await page.goto("/");
  await page.getByRole("button", { name: "New Trip" }).click();
  const home = page.getByRole("combobox", { name: "Home" });
  await home.fill(homeQuery);
  await page.getByRole("option").first().waitFor();
  await home.press("ArrowDown");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}cities-home-${label}${dark}.png` });

  const trip = (await (
    await page.request.post("/api/trips", {
      data: { name: "Japan", startDate: "2027-05-01", endDate: "2027-05-20" },
    })
  ).json()) as { id: string };
  await page.goto(`/trips/${trip.id}/route?add=0`);
  const name = page.getByRole("form", { name: "New Stop" }).getByRole("combobox", { name: "Name" });
  await name.fill(stopQuery);
  await page.getByRole("option").first().waitFor();
  await name.press("ArrowDown");
  await name.press("ArrowDown");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}cities-stop-${label}${dark}.png` });
  await name.press("Enter");
  await page.screenshot({ path: `${out}cities-stop-picked-${label}${dark}.png` });
  console.log(`${out}cities-*-${label}${dark}.png`);
  await context.close();
}
await browser.close();
