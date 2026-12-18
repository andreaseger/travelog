// Screenshots for a quick visual check: bun apps/web/scripts/shot.ts /trips/abc [/other …]
// Saves desktop (1440×900) and phone (Pixel 7) PNGs to .data/shots/. BASE_URL defaults to the
// Vite dev server; set it to http://localhost:3100 to shoot the e2e server instead.
// E2E_LOGIN=1 (against a server with E2E=1): signs a fresh user in, seeds the demo Trip and
// replaces `:trip` in each path with its id, e.g. `/trips/:trip/route?leg=…`. `:share` becomes the
// token of a fresh Share link for that Trip, e.g. `/share/:share`.
// WIDTH=800 adds a third shot at that width (e.g. the tablet layout).
import { mkdirSync } from "node:fs";
import { chromium, devices, type BrowserContext } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:5173";
const out = new URL("../../../.data/shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const paths = process.argv.slice(2);
if (paths.length === 0) paths.push("/");

async function login(context: BrowserContext): Promise<{ tripId: string; share: string }> {
  const email = `shot-${crypto.randomUUID()}@example.com`;
  const res = await context.request.post(`${base}/api/test/login`, { data: { email, name: "Ana" } });
  if (!res.ok()) throw new Error(`test login failed (${res.status()}): is the server running with E2E=1?`);
  const seed = await context.request.post(`${base}/api/test/seed`);
  const { tripId } = (await seed.json()) as { tripId: string };
  if (!paths.some((p) => p.includes(":share"))) return { tripId, share: "" };
  const link = await context.request.post(`${base}/api/trips/${tripId}/sharing/link`);
  return { tripId, share: ((await link.json()) as { shareToken: string }).shareToken };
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
  const { tripId, share } = process.env.E2E_LOGIN ? await login(context) : { tripId: "", share: "" };
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`[${label}] page error:`, e.message));
  for (const path of paths) {
    await page.goto(base + path.replace(":trip", tripId).replace(":share", share), {
      waitUntil: "networkidle",
    });
    await page.evaluate(() => document.fonts.ready);
    const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root";
    const file = `${out}${name}-${label}${process.env.DARK ? "-dark" : ""}.png`;
    await page.screenshot({ path: file, fullPage: !!process.env.FULL });
    console.log(file);
  }
  await context.close();
}
await browser.close();
