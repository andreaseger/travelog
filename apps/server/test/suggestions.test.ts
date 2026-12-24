import { describe, expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import {
  E2E_GUIDES,
  E2E_PLACES,
  type FakeGuides,
  fakeGuides,
  fakePlaces,
  guideFrom,
} from "../src/integrations/fakes.ts";
import { fillCoordinates } from "../src/services/upkeep.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const MUSEUM = "wikivoyage:Osaka/Minami#see/Lantern Museum";
const BRIDGE = "wikivoyage:Osaka#see/Moon Bridge";

async function setup(guides: FakeGuides | null = fakeGuides(E2E_GUIDES, [{ title: "Osaka", km: 12 }])) {
  const f = await routeFixture({ places: fakePlaces(E2E_PLACES), guides });
  const { body } = await f.call(OWNER, "GET", f.base);
  const [seoul, , osaka] = body.stops.map((s: { destinationId: string }) => s.destinationId);
  await f.call(OWNER, "PATCH", `${f.base}/destinations/${osaka}`, { lang: "ja" });
  const path = (id = osaka, query = "") => `${f.base}/destinations/${id}/suggestions${query}`;
  const get = async (user = OWNER) => (await f.call(user, "GET", path())).body.found;
  const add = (ref: string, more: object = {}) =>
    f.call(OWNER, "POST", `${f.base}/ideas/from-place`, { ref, ...more });
  return { ...f, guides: guides!, seoul, osaka, path, get, add };
}
const named = (found: { suggestions: { name: string }[] }, name: string) =>
  found.suggestions.find((s) => s.name === name)!;

describe("Suggested Ideas of a Destination", () => {
  test("a city's places and its districts', each with where it is and what kind of Idea it makes", async () => {
    const f = await setup();
    const found = await f.get();
    expect(found).toMatchObject({
      page: { title: "Osaka", url: "https://en.wikivoyage.org/wiki/Osaka" },
      others: [],
      lang: "ja",
    });
    expect(named(found, "Lantern Museum")).toEqual({
      ref: MUSEUM,
      kind: "see",
      name: "Lantern Museum",
      localName: "提灯博物館",
      category: "museum",
      district: "Minami",
      section: "Museums",
      description: "How lanterns are made, with a workshop on Sundays.",
      address: null,
      directions: null,
      hours: "09:30-17:00, closed on Mondays",
      price: "¥600",
      phone: null,
      website: null,
      url: "https://en.wikivoyage.org/wiki/Osaka/Minami#Lantern_Museum",
      lat: 34.6812,
      lng: 135.4959,
      km: 1.5,
      ideaId: null,
    } as never);
    // Fetched once, for everybody.
    await f.get();
    expect(f.guides.calls).toEqual(["find Osaka", "page Osaka"]);
    expect((await f.call("stranger", "GET", f.path())).status).toBe(404);
  });

  test("one becomes an Idea with its spot, local name, hours and credit, also when the guide is away later", async () => {
    const f = await setup();
    await f.get();
    f.guides.failing = true;
    const { status, body: idea } = await f.add(MUSEUM);
    expect(status).toBe(201);
    expect(idea).toMatchObject({
      name: "Lantern Museum",
      localName: "提灯博物館",
      category: "museum",
      placeRef: MUSEUM,
      lat: 34.6812,
      lng: 135.4959,
      destinationId: null,
      notes: "",
    });
    const kept = {
      openingHours: { weekdayDescriptions: ["09:30-17:00, closed on Mondays"], periods: [] },
      guide: {
        url: "https://en.wikivoyage.org/wiki/Osaka/Minami#Lantern_Museum",
        description: "How lanterns are made, with a workshop on Sundays.",
        price: "¥600",
      },
    };
    const { body: place } = await f.call(OWNER, "GET", `/places/${encodeURIComponent(MUSEUM)}`);
    expect(place).toMatchObject(kept);
    // And for the offline copy.
    const { body } = await f.call(OWNER, "GET", `${f.base}/destinations/${f.osaka}/places`);
    expect(body.places).toMatchObject([kept]);
  });

  test("what the Trip has already is told, also when it was found another way", async () => {
    const f = await setup();
    const { body: searched } = await f.add("google:e2e-lantern-museum");
    const { body: added } = await f.add(BRIDGE, { destinationId: f.osaka });
    const found = await f.get();
    expect(named(found, "Lantern Museum")).toMatchObject({ ideaId: searched.id });
    expect(named(found, "Moon Bridge")).toMatchObject({ ideaId: added.id, lat: null, km: null });
    expect(found.suggestions.filter((s: { ideaId: string | null }) => s.ideaId)).toHaveLength(2);
  });

  test("one without a position is kept with the Destination, and isn't looked up again every day", async () => {
    const f = await setup();
    const { body: idea } = await f.add(BRIDGE, { destinationId: f.osaka });
    expect(idea).toMatchObject({ lat: null, destinationId: f.osaka, localName: "月の橋" });
    const places = fakePlaces([]);
    places.owns = () => true;
    expect(await fillCoordinates(f.db, places)).toEqual({ filled: 0, failed: 0 });
  });

  test("a Destination without a page offers others, and one of them can be taken", async () => {
    const f = await setup();
    const { body } = await f.call(OWNER, "GET", f.path(f.seoul));
    expect(body.found).toEqual({
      page: null,
      others: [{ title: "Osaka", km: 12 }],
      lang: null,
      suggestions: [],
    });
    const { body: other } = await f.call(OWNER, "GET", f.path(f.seoul, "?page=Osaka"));
    expect(other.found.page.title).toBe("Osaka");
    const { body: none } = await f.call(OWNER, "GET", f.path(f.seoul, "?page=Nowhere"));
    expect(none.found).toMatchObject({ page: null, suggestions: [] });
  });

  test("a failure says so and isn't kept; an old copy is served and renewed behind it", async () => {
    const f = await setup();
    f.guides.failing = true;
    const failed = await f.call(OWNER, "GET", f.path());
    expect([failed.status, failed.body.error]).toEqual([
      502,
      "Wikivoyage isn't answering. Try again in a few minutes.",
    ]);
    f.guides.failing = false;
    expect((await f.get()).suggestions).toHaveLength(9);

    f.db.update(schema.guideCache).set({ fetchedAt: "2026-01-01T00:00:00.000Z" }).run();
    f.guides.failing = true;
    expect((await f.get()).suggestions).toHaveLength(9);
    f.guides.failing = false;
    await f.get();
    await Bun.sleep(0);
    const rows = f.db.select().from(schema.guideCache).all();
    expect(rows.every((row) => row.fetchedAt > "2026-01-02")).toBe(true);
  });

  test("a big answer goes out compressed", async () => {
    const f = await setup();
    const res = await f.app.request(
      `/api${f.path()}`,
      f.as(OWNER, { headers: { "accept-encoding": "gzip" } }),
    );
    expect(res.headers.get("content-encoding")).toBe("gzip");
    const body = await new Response(res.body!.pipeThrough(new DecompressionStream("gzip"))).json();
    expect(body.found.suggestions).toHaveLength(9);
  });

  test("a Destination that is a district has the page of its own", async () => {
    const district = guideFrom(null, { "Seoul/Jongno": "==See==\n{{see|name=Gate|alt=문}}" });
    const f = await setup(fakeGuides([district], [{ title: "Seoul/Jongno", km: 1 }]));
    await f.call(OWNER, "GET", f.path(f.seoul, "?page=Seoul%2FJongno"));
    const { body } = await f.add("wikivoyage:Seoul/Jongno#see/Gate", { destinationId: f.seoul });
    expect(body).toMatchObject({ name: "Gate" });
    expect(f.guides.calls).toEqual(["page Seoul/Jongno"]);
  });

  test("off without open data", async () => {
    const f = await setup(null);
    expect((await f.call(OWNER, "GET", f.path())).status).toBe(503);
    expect((await f.call(OWNER, "GET", "/config")).body.suggestionsEnabled).toBe(false);
  });
});
