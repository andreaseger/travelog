import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { E2E_HIGH_SPEED_RAIL, fakeTransitLines } from "../src/integrations/fakes.ts";
import { createOverpass } from "../src/integrations/overpass.ts";
import { makeApp } from "./helpers.ts";

const PATH = "/high-speed-rail";
/** A straight track between two points, as Overpass tells it. */
const track = (...points: [number, number][]) => ({
  type: "way",
  geometry: points.map(([lon, lat]) => ({ lat, lon })),
});

function setup(env: Record<string, string> = {}) {
  const transit = fakeTransitLines([]);
  const t = makeApp(env, {}, { transit });
  const people = ["ana", "coeditor"].map((id) => ({ id, name: id, email: `${id}@example.com` }));
  t.db.insert(schema.user).values(people).run();
  const status = async () => (await t.call("ana", "GET", PATH)).body;
  const done = async () => {
    while ((await status()).updating) await Bun.sleep(1);
  };
  return { ...t, transit, status, done };
}

test("a click has the server fetch the railways, which a map without a session then gets", async () => {
  const { app, call, status, transit, done } = setup();
  // The server comes with some.
  const before = await status();
  expect(before).toMatchObject({ updating: false, problem: null });
  const shipped = await app.request(`/api${PATH}/lines?of=${before.fetchedAt}`);
  expect((await shipped.json()).coordinates.length).toBeGreaterThan(1000);

  let answer = () => {};
  transit.slow = new Promise((resolve) => (answer = resolve));
  expect(await call("ana", "POST", PATH)).toMatchObject({ status: 202, body: { updating: true } });
  answer();
  await done();
  const { fetchedAt, problem } = await status();
  expect(fetchedAt > before.fetchedAt).toBe(true);
  expect(problem).toBeNull();

  const lines = await app.request(`/api${PATH}/lines?of=${fetchedAt}`);
  expect(lines.headers.get("cache-control")).toContain("immutable");
  expect(await lines.json()).toEqual({ type: "MultiLineString", coordinates: E2E_HIGH_SPEED_RAIL });
  const zipped = await app.request(`/api${PATH}/lines`, { headers: { "accept-encoding": "gzip, br" } });
  expect(zipped.headers.get("content-encoding")).toBe("gzip");
  expect(zipped.headers.get("cache-control")).toBe("no-cache");
  expect(JSON.parse(new TextDecoder().decode(Bun.gunzipSync(await zipped.bytes())))).toHaveProperty("type");
});

test("a failed update says so and keeps the railways there were", async () => {
  const { call, status, transit, done } = setup();
  await call("ana", "POST", PATH);
  await done();
  const before = await status();
  transit.failing = true;
  await call("ana", "POST", PATH);
  await done();
  expect(await status()).toEqual({ ...before, problem: expect.stringContaining("keeps the lines it had") });
});

test("railways that lack most of the lines are refused", async () => {
  const { call, status, transit, done } = setup();
  const before = await status();
  transit.highSpeedRail = async () => E2E_HIGH_SPEED_RAIL.map((path) => path.slice(0, 100));
  await call("ana", "POST", PATH);
  await done();
  expect(await status()).toEqual({ ...before, problem: expect.any(String) });
});

test("only people of the server start an update", async () => {
  const { app, call, status } = setup({ ALLOWED_EMAILS: "ana@example.com" });
  expect((await app.request(`/api${PATH}`, { method: "POST" })).status).toBe(401);
  expect((await call("coeditor", "POST", PATH)).status).toBe(403);
  expect((await status()).updating).toBe(false);
  expect((await makeApp().call("ana", "POST", PATH)).status).toBe(503);
});

test("Overpass is asked part by part, again after a refusal, and both tracks become one path", async () => {
  const asked: string[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    const query = new URLSearchParams(init.body as string).get("data")!;
    asked.push(/bbox:([^\]]+)/.exec(query)![1]!);
    if (asked.length === 2) return new Response("busy", { status: 429 });
    const [south, west, north, east] = asked.at(-1)!.split(",").map(Number) as [
      number,
      number,
      number,
      number,
    ];
    // Two tracks 20 m apart near Osaka, in whichever part that is.
    const here = south < 34.7 && north > 34.7 && west < 135.4 && east > 135.6;
    const elements = [track([135.4, 34.7], [135.6, 34.7]), track([135.6, 34.7002], [135.4, 34.7002])];
    return Response.json({ elements: here ? elements : [] });
  }) as unknown as typeof fetch;
  const paths = await createOverpass("test/1.0", fetchFn, 0, 1).highSpeedRail();
  expect(asked[2]).toBe(asked[1]!);
  expect(new Set(asked).size).toBe(asked.length - 1);
  expect(paths).toHaveLength(1);
  expect(new Set(paths[0]!.map(([lng]) => lng))).toEqual(new Set([135.4, 135.6]));

  const empty = (async () => Response.json({ elements: [] })) as unknown as typeof fetch;
  expect(createOverpass("test/1.0", empty, 0, 1).highSpeedRail()).rejects.toThrow("knows no");
});
