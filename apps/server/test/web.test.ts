import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serveWeb } from "../src/web.ts";
import { makeApp } from "./helpers.ts";

let dist: string;
beforeAll(() => {
  dist = mkdtempSync(join(tmpdir(), "travelog-web-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), '<div id="root"></div>');
  writeFileSync(join(dist, "assets/index-1a2b3c.js"), "export {};");
});
afterAll(() => rmSync(dist, { recursive: true }));

test("the web app answers for its own addresses, and hashed files are kept for good", async () => {
  const { app } = makeApp();
  serveWeb(app, dist);
  for (const path of ["/", "/trips/unknown/route"]) {
    const page = await app.request(path);
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-cache");
    expect(await page.text()).toContain('<div id="root">');
  }
  const script = await app.request("/assets/index-1a2b3c.js");
  expect(script.status).toBe(200);
  expect(script.headers.get("cache-control")).toContain("immutable");
});

test("a missing file of an older build, or an unknown API address, is a 404 and not the app's HTML", async () => {
  const { app } = makeApp();
  serveWeb(app, dist);
  for (const path of ["/assets/index-0000000.js", "/api/nothing", "/ics/nothing", "/.well-known/nothing"]) {
    const res = await app.request(path);
    expect([path, res.status]).toEqual([path, 404]);
    expect(await res.text()).not.toContain('<div id="root">');
  }
});
