// Screenshots for a quick visual check: bun apps/web/scripts/shot.ts /trips/abc [/other …]
// Saves desktop (1440×900) and phone (Pixel 7) PNGs to .data/shots/ (OUT=quiet-a: in that folder of it). BASE_URL defaults to the
// Vite dev server; set it to http://localhost:3100 to shoot the e2e server instead.
// E2E_LOGIN=1 (against a server with E2E=1): signs a fresh user in, seeds the demo Trip and
// replaces `:trip` in each path with its id, e.g. `/trips/:trip/route?leg=…`. `:share` becomes the
// token of a fresh Share link for that Trip, e.g. `/share/:share`. `:long` becomes the id of an
// 12-Stop Trip through China, under way, with no Ideas (for the route strip and empty maps).
// COLOURED=1 shows coloured Stops, DARK=1 dark.
// WIDTH=800 adds a third shot at that width (e.g. the tablet layout).
import { mkdirSync } from "node:fs";
import { chromium, devices, type BrowserContext } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:5173";
const out = new URL(`../../../.data/shots/${process.env.OUT ? `${process.env.OUT}/` : ""}`, import.meta.url)
  .pathname;
mkdirSync(out, { recursive: true });
const paths = process.argv.slice(2);
if (paths.length === 0) paths.push("/");

/** Twelve Stops of three nights from nine days ago, made through the API. */
async function longTrip(context: BrowserContext): Promise<string> {
  const cities: [string, number, number][] = [
    ["Beijing", 39.9042, 116.4074],
    ["Xi'an", 34.3416, 108.9398],
    ["Chengdu", 30.5728, 104.0668],
    ["Chongqing", 29.563, 106.5516],
    ["Zhangjiajie", 29.117, 110.4792],
    ["Guilin", 25.2736, 110.29],
    ["Yangshuo", 24.7781, 110.4966],
    ["Hong Kong", 22.3193, 114.1694],
    ["Shanghai", 31.2304, 121.4737],
    ["Hangzhou", 30.2741, 120.1551],
    ["Suzhou", 31.2989, 120.5853],
    ["Nanjing", 32.0603, 118.7969],
  ];
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const post = async (path: string, data: object) => {
    const res = await context.request.post(`${base}/api${path}`, { data });
    if (!res.ok()) throw new Error(`POST ${path} failed (${res.status()}): ${await res.text()}`);
    return (await res.json()) as { id: string };
  };
  const start = -9;
  const trip = await post("/trips", {
    name: "China",
    startDate: day(start),
    endDate: day(start + cities.length * 3),
    homeTimeZone: "Asia/Shanghai",
  });
  for (const [i, [name, lat, lng]] of cities.entries()) {
    const destination = await post(`/trips/${trip.id}/destinations`, { name, lat, lng });
    await post(`/trips/${trip.id}/stops`, {
      destinationId: destination.id,
      arriveDate: day(start + i * 3),
      departDate: day(start + i * 3 + 3),
    });
  }
  return trip.id;
}

async function login(context: BrowserContext): Promise<{ tripId: string; share: string; long: string }> {
  const email = `shot-${crypto.randomUUID()}@example.com`;
  const res = await context.request.post(`${base}/api/test/login`, { data: { email, name: "Ana" } });
  if (!res.ok()) throw new Error(`test login failed (${res.status()}): is the server running with E2E=1?`);
  const seed = await context.request.post(`${base}/api/test/seed`);
  const { tripId } = (await seed.json()) as { tripId: string };
  const long = paths.some((p) => p.includes(":long")) ? await longTrip(context) : "";
  if (!paths.some((p) => p.includes(":share"))) return { tripId, share: "", long };
  const link = await context.request.post(`${base}/api/trips/${tripId}/sharing/link`);
  return { tripId, share: ((await link.json()) as { shareToken: string }).shareToken, long };
}

const browser = await chromium.launch();
const sizes: [string, object][] = [
  ["desktop", { viewport: { width: 1440, height: 900 } }],
  ["phone", devices["Pixel 7"]],
];
if (process.env.WIDTH)
  sizes.push([`w${process.env.WIDTH}`, { viewport: { width: +process.env.WIDTH, height: 900 } }]);
for (const [label, opts] of sizes) {
  const context = await browser.newContext({ ...opts, colorScheme: process.env.DARK ? "dark" : "light" });
  const { tripId, share, long } = process.env.E2E_LOGIN
    ? await login(context)
    : { tripId: "", share: "", long: "" };
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`[${label}] page error:`, e.message));
  for (const path of paths) {
    await page.goto(base + path.replace(":trip", tripId).replace(":share", share).replace(":long", long), {
      waitUntil: "networkidle",
    });
    if (process.env.COLOURED)
      await page.evaluate(() => (document.documentElement.dataset.stops = "coloured"));
    await page.evaluate(() => document.fonts.ready);
    const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root";
    const file = `${out}${name}-${label}${process.env.DARK ? "-dark" : ""}${process.env.COLOURED ? "-coloured" : ""}.png`;
    await page.screenshot({ path: file, fullPage: !!process.env.FULL });
    console.log(file);
  }
  await context.close();
}
await browser.close();
