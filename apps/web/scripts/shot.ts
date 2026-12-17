// Screenshots for a quick visual check: bun apps/web/scripts/shot.ts /trips/abc [/other …]
// Saves desktop (1440×900) and phone (Pixel 7) PNGs to .data/shots/. BASE_URL defaults to the
// Vite dev server; set it to http://localhost:3100 to shoot the e2e server instead.
import { mkdirSync } from "node:fs";
import { chromium, devices } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:5173";
const out = new URL("../../../.data/shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const paths = process.argv.slice(2);
if (paths.length === 0) paths.push("/");

const browser = await chromium.launch();
for (const [label, opts] of [
  ["desktop", { viewport: { width: 1440, height: 900 } }],
  ["phone", devices["Pixel 7"]],
] as const) {
  const context = await browser.newContext({ ...opts, colorScheme: process.env.DARK ? "dark" : "light" });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`[${label}] page error:`, e.message));
  for (const path of paths) {
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const file = `${out}${path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root"}-${label}.png`;
    await page.screenshot({ path: file, fullPage: !!process.env.FULL });
    console.log(file);
  }
  await context.close();
}
await browser.close();
