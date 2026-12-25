import { describe, expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { fakeRoutes } from "../src/integrations/fakes.ts";
import { IntegrationError, type RoutesProvider } from "../src/integrations/types.ts";
import { createValhalla } from "../src/integrations/valhalla.ts";
import { purgeRouteCache } from "../src/services/upkeep.ts";
import { refreshDayRoutes, transitDeparture } from "../src/services/hop-routes.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const DATE = "2027-04-02";

async function dayWithVisits(...routes: RoutesProvider[]) {
  const f = await routeFixture({ routes });
  const idea = async (name: string, lat: number, lng: number) =>
    (await f.call(OWNER, "POST", `${f.base}/ideas`, { name, lat, lng })).body;
  const palace = await idea("Gyeongbokgung", 37.5796, 126.977);
  const market = await idea("Gwangjang Market", 37.57, 126.9997);
  for (const i of [palace, market]) {
    await f.call(OWNER, "POST", `${f.base}/days/${DATE}/entries`, { kind: "visit", ideaId: i.id });
  }
  const day = (query = "") => f.call(OWNER, "GET", `${f.base}/days/${DATE}${query}`).then((r) => r.body);
  return { ...f, palace, market, day };
}

const hops = (day: any) => day.items.filter((i: any) => i.hop).map((i: any) => i.hop);

describe("Hops from the routes provider", () => {
  test("?refresh=routes fills the cache, and the Day Plan uses Google's minutes", async () => {
    const routes = fakeRoutes(() => ({ minutes: 17, meters: 2100 }));
    const f = await dayWithVisits(routes);

    expect(hops(await f.day()).map((h: any) => h.source)).toEqual(["estimate", "estimate", "estimate"]);
    expect(routes.calls).toHaveLength(0);

    const day = await f.day("?refresh=routes");
    expect(hops(day)).toEqual([
      { mode: "transit", minutes: 17, meters: 2100, source: "google" },
      { mode: "transit", minutes: 17, meters: 2100, source: "google" },
      { mode: "transit", minutes: 17, meters: 2100, source: "google" },
    ]);
    // Hotel → palace → market → hotel: three pairs, asked once, with a transit departure time.
    expect(routes.calls).toHaveLength(1);
    expect(routes.calls[0]!.mode).toBe("transit");
    expect(routes.calls[0]!.pairs).toHaveLength(3);
    expect(routes.calls[0]!.pairs[0]!.departAt).toBeInstanceOf(Date);
    expect(f.db.select().from(schema.routeCache).all()).toHaveLength(3);

    // Cached: a plain request uses them, and another refresh asks nothing.
    expect(hops(await f.day()).every((h: any) => h.source === "google")).toBe(true);
    await f.day("?refresh=routes");
    expect(routes.calls).toHaveLength(1);
  });

  test("routes older than a year are fetched again", async () => {
    let minutes = 17;
    const routes = fakeRoutes(() => ({ minutes, meters: null }));
    const f = await dayWithVisits(routes);
    await f.day("?refresh=routes");

    const old = new Date(Date.now() - 366 * 86_400_000).toISOString();
    f.db.update(schema.routeCache).set({ fetchedAt: old }).run();
    expect(hops(await f.day()).every((h: any) => h.source === "estimate")).toBe(true);

    minutes = 23;
    const day = await f.day("?refresh=routes");
    expect(routes.calls).toHaveLength(2);
    expect(hops(day).map((h: any) => [h.source, h.minutes])).toEqual([
      ["google", 23],
      ["google", 23],
      ["google", 23],
    ]);
    expect(f.db.select().from(schema.routeCache).all()).toHaveLength(3);
  });

  test("the daily purge deletes travel times older than a year and keeps the rest", async () => {
    const f = await dayWithVisits(fakeRoutes(() => ({ minutes: 17, meters: null })));
    await f.day("?refresh=routes");
    const [oldest] = f.db.select().from(schema.routeCache).all();
    const old = new Date(Date.now() - 366 * 86_400_000).toISOString();
    f.db
      .update(schema.routeCache)
      .set({ fetchedAt: old })
      .where(eq(schema.routeCache.fromKey, oldest!.fromKey))
      .run();

    expect(purgeRouteCache(f.db)).toBe(1);
    expect(f.db.select().from(schema.routeCache).all()).toHaveLength(2);
  });

  test("after a quota error the provider is left alone, and estimates stay", async () => {
    let asked = 0;
    const f = await dayWithVisits({
      source: "google",
      supports: () => true,
      durations: async () => {
        asked++;
        throw new IntegrationError("Google Routes answered 429: Quota exceeded", 502, 429);
      },
    });
    await f.day("?refresh=routes");
    expect(hops(await f.day("?refresh=routes")).every((h: any) => h.source === "estimate")).toBe(true);
    expect(asked).toBe(1);
  });

  test("where Google has no route, the estimate is cached and not asked again", async () => {
    const routes = fakeRoutes(() => null);
    const f = await dayWithVisits(routes);
    const day = await f.day("?refresh=routes");
    expect(hops(day).every((h: any) => h.source === "estimate")).toBe(true);
    expect(
      f.db
        .select()
        .from(schema.routeCache)
        .all()
        .map((r) => r.source),
    ).toEqual(["estimate", "estimate", "estimate"]);
    await f.day("?refresh=routes");
    expect(routes.calls).toHaveLength(1);
  });

  test("a manual mode is fetched in that mode; manual minutes are never asked", async () => {
    const routes = fakeRoutes((_, mode) => ({ minutes: mode === "walk" ? 31 : 12, meters: null }));
    const f = await dayWithVisits(routes);
    const plan = await f.day();
    const [palaceEntry, marketEntry] = plan.items.filter((i: any) => i.kind === "visit");
    await f.call(OWNER, "PATCH", `${f.base}/entries/${palaceEntry.entry.id}`, { hopMinutes: 5 });
    await f.call(OWNER, "PATCH", `${f.base}/entries/${marketEntry.entry.id}`, { hopMode: "walk" });

    const day = await f.day("?refresh=routes");
    expect(hops(day).map((h: any) => [h.mode, h.minutes, h.source])).toEqual([
      ["transit", 5, "manual"],
      ["walk", 31, "google"],
      ["transit", 12, "google"],
    ]);
    expect(
      routes.calls.map((c) => [c.mode, c.pairs.length]).sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual([
      ["transit", 1],
      ["walk", 1],
    ]);
  });

  test("the travel mode of all Trips, the Trip or the Destination is what routes are asked for", async () => {
    const routes = fakeRoutes((_, mode) => ({ minutes: mode === "taxi" ? 14 : 25, meters: null }));
    const f = await dayWithVisits(routes);
    const modes = async () => hops(await f.day("?refresh=routes")).map((h: any) => [h.mode, h.minutes]);
    const destination = `${f.base}/destinations/${f.seoulD.id}`;
    await f.call(OWNER, "PATCH", "/defaults", { travelMode: "car" });
    expect(new Set((await modes()).map(([mode]: any) => mode))).toEqual(new Set(["car"]));
    await f.call(OWNER, "PATCH", f.base, { travelMode: "transit" });
    expect(await modes()).toEqual([
      ["transit", 25],
      ["transit", 25],
      ["transit", 25],
    ]);
    const set = await f.call(OWNER, "PATCH", destination, { travelMode: "taxi" });
    expect(set.body).toMatchObject({ travelMode: "taxi", own: { travelMode: "taxi" } });
    expect(await modes()).toEqual([
      ["taxi", 14],
      ["taxi", 14],
      ["taxi", 14],
    ]);

    // A Hop's own mode wins; null goes back to the Destination's, and that back to the Trip's.
    const [, market] = (await f.day()).items.filter((i: any) => i.kind === "visit");
    const entry = `${f.base}/entries/${market.entry.id}`;
    await f.call(OWNER, "PATCH", entry, { hopMode: "transit" });
    expect((await modes()).map(([mode]: any) => mode)).toEqual(["taxi", "transit", "taxi"]);
    await f.call(OWNER, "PATCH", entry, { hopMode: null });
    await f.call(OWNER, "PATCH", destination, { travelMode: null });
    expect((await modes()).map(([mode]: any) => mode)).toEqual(["transit", "transit", "transit"]);
    expect((await f.call(OWNER, "PATCH", destination, { travelMode: "horse" })).status).toBe(400);
  });

  test("a Destination without a place on the map still says how to get around on its days", async () => {
    const f = await dayWithVisits();
    const patch = { travelMode: "taxi", lat: null, lng: null };
    await f.call(OWNER, "PATCH", `${f.base}/destinations/${f.seoulD.id}`, patch);
    for (const d of [f.busanD, f.osakaD])
      await f.call(OWNER, "PATCH", `${f.base}/destinations/${d.id}`, { travelMode: "walk" });
    expect(hops(await f.day()).map((h: any) => h.mode)).toEqual(["taxi", "taxi", "taxi"]);
  });

  test("a Stay goes by its own Stop's city, also when another Destination is closer", async () => {
    const f = await dayWithVisits();
    const near = { name: "Myeongdong", lat: f.seoulHotel.lat, lng: f.seoulHotel.lng, travelMode: "car" };
    await f.call(OWNER, "POST", `${f.base}/destinations`, near);
    await f.call(OWNER, "PATCH", `${f.base}/destinations/${f.seoulD.id}`, { travelMode: "taxi" });
    expect(hops(await f.day())[0].mode).toBe("taxi");
  });

  test("each mode goes to the first source that has it; without one nothing is cached", async () => {
    const open = fakeRoutes(() => ({ minutes: 31, meters: null }), {
      source: "valhalla",
      supports: (mode) => mode !== "transit",
    });
    const f = await dayWithVisits(open);
    const [, market] = (await f.day()).items.filter((i: any) => i.kind === "visit");
    await f.call(OWNER, "PATCH", `${f.base}/entries/${market.entry.id}`, { hopMode: "walk" });
    expect(hops(await f.day("?refresh=routes")).map((h: any) => [h.mode, h.source])).toEqual([
      ["transit", "estimate"],
      ["walk", "valhalla"],
      ["transit", "estimate"],
    ]);
    expect(f.db.select().from(schema.routeCache).all()).toHaveLength(1);
  });

  test("reordering a day fetches the new pairs", async () => {
    const routes = fakeRoutes(() => ({ minutes: 9, meters: null }));
    const f = await dayWithVisits(routes);
    const visits = (await f.day()).items.filter((i: any) => i.kind === "visit");
    const res = await f.call(OWNER, "PUT", `${f.base}/days/${DATE}/order`, {
      ids: [visits[1].entry.id, visits[0].entry.id],
    });
    expect(res.status).toBe(200);
    expect(res.body.items[1].entry.idea.name).toBe("Gwangjang Market");
    expect(hops(res.body).every((h: any) => h.source === "google")).toBe(true);
  });

  test("a slow provider never holds the Day Plan for longer than the timeout", async () => {
    const hanging: RoutesProvider = {
      source: "google",
      supports: () => true,
      durations: () => new Promise(() => {}),
    };
    const f = await dayWithVisits(hanging);
    const ctx = {
      db: f.db,
      principal: { kind: "user" as const, userId: OWNER, name: OWNER, canWrite: true, canDelete: true },
    };
    const started = performance.now();
    await refreshDayRoutes(ctx, [hanging], f.trip.id, DATE, 20);
    expect(performance.now() - started).toBeLessThan(500);
  });

  test("a failing provider leaves the estimates", async () => {
    const failing: RoutesProvider = {
      source: "google",
      supports: () => true,
      durations: async () => {
        throw new Error("quota exceeded");
      },
    };
    const f = await dayWithVisits(failing);
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      const day = await f.day("?refresh=routes");
      expect(hops(day).every((h: any) => h.source === "estimate")).toBe(true);
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(1);
  });
});

test("Valhalla: a day's walks are one matrix, and pairs too far to walk are left out", async () => {
  const at = (lat: number) => ({ lat, lng: 127 });
  const bodies: any[] = [];
  const valhalla = createValhalla(
    "Travelog/test",
    (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      const none = { time: null, distance: null };
      return Response.json({
        sources_to_targets: [
          [{ time: 61, distance: 0.08 }, none],
          [none, none],
        ],
      });
    }) as unknown as typeof fetch,
    0,
  );
  const pairs = [
    { from: at(37.5), to: at(37.51) },
    { from: at(37.51), to: at(37.52) },
    { from: at(37.52), to: at(39) },
  ];
  expect(await valhalla.durations(pairs, "walk")).toEqual([{ minutes: 2, meters: 80 }, null, null]);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ costing: "pedestrian", sources: [{ lat: 37.5 }, { lat: 37.51 }] });
  expect(valhalla.supports("transit")).toBe(false);
});

describe("transitDeparture", () => {
  const seoul = { lat: 37.56, lng: 126.98 };
  const now = new Date("2026-12-18T03:00:00Z");

  test("a date within the timetable window keeps its own local time", () => {
    expect(transitDeparture("2027-01-05", "09:00", seoul, now).toISOString()).toBe(
      "2027-01-05T00:00:00.000Z",
    );
  });

  test("a date months ahead moves to the same weekday and time in the coming week", () => {
    // 2027-06-01 is a Tuesday; the next Tuesday after now is 2026-12-22.
    expect(transitDeparture("2027-06-01", "09:00", seoul, now).toISOString()).toBe(
      "2026-12-22T00:00:00.000Z",
    );
    // A past date too.
    expect(transitDeparture("2026-11-03", "09:00", seoul, now).toISOString()).toBe(
      "2026-12-22T00:00:00.000Z",
    );
  });
});
