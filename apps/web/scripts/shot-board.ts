// Screenshots of signed-in pages on the e2e server (E2E=1): signs a fresh user in, seeds the demo
// Trip and replaces {trip} in each path with its id. "path|A|B" clicks the buttons named A, then B
// (a name starting with "~" matches any button containing it). {dest:Tokyo} is that Destination's id,
// {stop:3} the id of Stop 3 and {day:21} the date of Day 21.
//   BASE_URL=http://localhost:3100 bun apps/web/scripts/shot-board.ts "/trips/{trip}/stops/{stop:5}|~Senso-ji"
// Saves desktop (1440×900) and phone (Pixel 7) PNGs to .data/shots/ (DARK=1, FULL=1 as in shot.ts).
import { mkdirSync } from "node:fs";
import { chromium, devices } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:3100";
const out = new URL("../../../.data/shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const targets = process.argv.slice(2);

const browser = await chromium.launch();
for (const [label, opts] of [
  ["desktop", { viewport: { width: 1440, height: 900 } }],
  ["phone", devices["Pixel 7"]],
] as const) {
  const context = await browser.newContext({
    ...opts,
    baseURL: base,
    colorScheme: process.env.DARK ? "dark" : "light",
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`[${label}] page error:`, e.message));
  await page.request.post("/api/test/login", { data: { email: `shot-${crypto.randomUUID()}@example.com` } });
  const { tripId } = (await (await page.request.post("/api/test/seed")).json()) as { tripId: string };
  const overview = (await (await page.request.get(`/api/trips/${tripId}`)).json()) as {
    destinations: { id: string; name: string }[];
    stops: { id: string; number: number }[];
    days: { date: string; dayNumber: number }[];
  };
  for (const target of targets) {
    const resolved = target
      .replace("{trip}", tripId)
      .replace(
        /\{dest:([^}]+)\}/g,
        (_, n: string) => overview.destinations.find((d) => d.name === n)?.id ?? n,
      )
      .replace(/\{stop:(\d+)\}/g, (_, n: string) => overview.stops.find((s) => s.number === +n)?.id ?? n)
      .replace(/\{day:(\d+)\}/g, (_, n: string) => overview.days.find((d) => d.dayNumber === +n)?.date ?? n);
    const [path = "/", ...clicks] = resolved.split("|");
    await page.goto(path, { waitUntil: "networkidle" });
    for (const click of clicks) {
      const name = click.startsWith("~") ? click.slice(1) : click;
      await page
        .getByRole("button", { name, exact: !click.startsWith("~") })
        .first()
        .click();
      await page.waitForLoadState("networkidle");
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const name = `${target
      .replace(/\{trip\}/, "trip")
      .replace(/\{dest:([^}]+)\}/g, "$1")
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_|_$/g, "")}`;
    const file = `${out}${name}-${label}${process.env.DARK ? "-dark" : ""}.png`;
    await page.screenshot({ path: file, fullPage: !!process.env.FULL });
    console.log(file);
  }
  await context.close();
}
await browser.close();
