import { describe, expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const JOGYESA = {
  ref: "google:ChIJjogyesa0000000000001",
  name: "Jogyesa",
  localNames: { ko: "조계사" },
  location: { lat: 37.5741, lng: 126.9817 },
  types: ["buddhist_temple", "place_of_worship", "tourist_attraction"],
  primaryType: "buddhist_temple",
  address: "55 Ujeongguk-ro, Jongno District, Seoul",
  openingHours: {
    weekdayDescriptions: ["Monday: Open 24 hours"],
    periods: [{ open: { day: 0, hour: 0, minute: 0 }, close: null }],
  },
};
const MARKET = {
  ref: "google:ChIJgwangjang000000000002",
  name: "Gwangjang Market",
  localNames: { ko: "광장시장" },
  location: { lat: 37.57, lng: 126.9997 },
  types: ["market", "food", "point_of_interest"],
  primaryType: "market",
};

async function setup(links: Record<string, string> = {}) {
  const places = fakePlaces([JOGYESA, MARKET], links);
  const f = await routeFixture({ places });
  await f.call(OWNER, "PATCH", `${f.base}/destinations/${f.seoulD.id}`, { lang: "ko" });
  const fromPlace = (body: unknown) =>
    f.call(OWNER, "POST", `${f.base}/destinations/${f.seoulD.id}/ideas/from-place`, body);
  return { ...f, places, fromPlace };
}

describe("places", () => {
  test("an Idea from a place keeps its ref and spot; the details are fetched once and then kept", async () => {
    const f = await setup();
    const search = await f.call(OWNER, "GET", "/places/search?q=jogye&near=37.57,126.98");
    expect(search.status).toBe(200);
    expect(search.body.results).toEqual([
      {
        ref: JOGYESA.ref,
        name: "Jogyesa",
        address: JOGYESA.address,
        location: JOGYESA.location,
        types: JOGYESA.types,
      },
    ]);

    const before = Date.now();
    const created = await f.fromPlace({ ref: JOGYESA.ref, priority: "must" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: "Jogyesa",
      localName: "조계사",
      category: "temple",
      priority: "must",
      placeRef: JOGYESA.ref,
      lat: 37.5741,
      lng: 126.9817,
      address: null,
      links: [],
    });
    expect(Date.parse(created.body.coordsFetchedAt)).toBeGreaterThanOrEqual(before - 1000);

    // Address and hours are there without asking the source again, one by one or all at once.
    const asked = f.places.calls.length;
    const details = await f.call(OWNER, "GET", `/places/${JOGYESA.ref}`);
    expect(details.body).toMatchObject({
      name: "Jogyesa",
      address: JOGYESA.address,
      openingHours: JOGYESA.openingHours,
    });
    const known = await f.call(OWNER, "GET", `${f.base}/destinations/${f.seoulD.id}/places`);
    expect(known.body.places).toEqual([details.body]);
    expect(f.places.calls).toHaveLength(asked);
  });

  test("an old copy is served at once and renewed behind it; when the source fails it stays", async () => {
    const f = await setup();
    const hours = async () =>
      (await f.call(OWNER, "GET", `/places/${JOGYESA.ref}`)).body.openingHours.weekdayDescriptions;
    await hours();
    const age = () => f.db.update(schema.placeCache).set({ fetchedAt: "2026-01-01T00:00:00.000Z" }).run();
    age();
    const place = f.places.places.get(JOGYESA.ref)!;
    f.places.places.set(JOGYESA.ref, {
      ...place,
      openingHours: { weekdayDescriptions: ["Monday: Closed"], periods: [] },
    });
    expect(await hours()).toEqual(["Monday: Open 24 hours"]);
    expect(await hours()).toEqual(["Monday: Closed"]);

    age();
    f.places.places.delete(JOGYESA.ref);
    expect(await hours()).toEqual(["Monday: Closed"]);
    expect(await hours()).toEqual(["Monday: Closed"]);
  });

  test("what the user sends wins over the place's own name and category", async () => {
    const f = await setup();
    const { body } = await f.fromPlace({ ref: MARKET.ref, name: "Bindaetteok lunch", category: "food" });
    expect(body).toMatchObject({ name: "Bindaetteok lunch", localName: "광장시장", category: "food" });
  });

  test("autocomplete passes the session on", async () => {
    const f = await setup();
    const { body } = await f.call(OWNER, "GET", "/places/autocomplete?input=market&session=s-1");
    expect(body.suggestions).toEqual([
      { ref: MARKET.ref, mainText: "Gwangjang Market", secondaryText: null, types: MARKET.types },
    ]);
    expect((await f.call(OWNER, "GET", "/places/autocomplete?input=market")).status).toBe(400);
  });

  test("pasted links: a place id, a short link, a name next to a pin, and a bare pin", async () => {
    const f = await setup({
      "https://maps.app.goo.gl/jogye": `https://www.google.com/maps/place/Jogyesa/@37.57,126.98,17z/data=!3m1!4b1!4m6!3m5!8m2!3d37.5741!4d126.9817!19s${JOGYESA.ref.slice(7)}`,
    });
    const byId = await f.fromPlace({
      url: `https://www.google.com/maps/search/?api=1&query=Gwangjang&query_place_id=${MARKET.ref.slice(7)}`,
    });
    expect(byId.body).toMatchObject({ placeRef: MARKET.ref, name: "Gwangjang Market", category: "shopping" });
    expect(byId.body.links).toEqual([expect.stringContaining("query_place_id")]);

    const short = await f.fromPlace({ url: "https://maps.app.goo.gl/jogye" });
    expect(short.body).toMatchObject({ placeRef: JOGYESA.ref, category: "temple" });

    // No id in the link: the name is searched near the pin.
    const named = await f.fromPlace({
      url: "https://www.google.com/maps/place/Gwangjang+Market/@37.5700,126.9997,17z/data=!4m2!3m1!8m2!3d37.57!4d126.9997",
    });
    expect(named.body.placeRef).toBe(MARKET.ref);

    // A pin with nothing at it: an Idea at that spot, without a ref.
    const pin = await f.fromPlace({
      url: "https://maps.google.com/?q=37.5512,126.9882",
      name: "Namsan view",
    });
    expect(pin.body).toMatchObject({
      name: "Namsan view",
      placeRef: null,
      lat: 37.5512,
      lng: 126.9882,
      coordsFetchedAt: null,
    });

    const nothing = await f.fromPlace({ url: "https://www.google.com/maps/dir/Seoul/Busan" });
    expect(nothing.status).toBe(400);
  });

  test("without a key: 503 for search and details, but a link with a pin still makes an Idea", async () => {
    const f = await routeFixture();
    const search = await f.call(OWNER, "GET", "/places/search?q=temple");
    expect(search.status).toBe(503);
    expect(search.body.error).toContain("GOOGLE_SERVER_API_KEY");
    expect((await f.call(OWNER, "GET", `/places/${JOGYESA.ref}`)).status).toBe(503);
    const fromPlace = (body: unknown) =>
      f.call(OWNER, "POST", `${f.base}/destinations/${f.seoulD.id}/ideas/from-place`, body);
    expect((await fromPlace({ ref: JOGYESA.ref })).status).toBe(503);

    const pin = await fromPlace({ url: "https://www.google.com/maps/place/Namsan/@37.55,126.99,15z" });
    expect(pin.status).toBe(201);
    expect(pin.body).toMatchObject({ name: "Namsan", lat: 37.55, lng: 126.99, placeRef: null });

    // Manual Ideas work as before.
    const manual = await f.call(OWNER, "POST", `${f.base}/destinations/${f.seoulD.id}/ideas`, {
      name: "Try sannakji",
    });
    expect(manual.status).toBe(201);
  });

  test("place routes need a signed-in user, and refs must belong to the provider", async () => {
    const f = await setup();
    expect((await f.app.request("/api/places/search?q=temple")).status).toBe(401);
    expect((await f.call(OWNER, "GET", "/places/amap:B0FF")).status).toBe(400);
    expect((await f.fromPlace({ ref: JOGYESA.ref, url: "https://maps.google.com/?q=1,2" })).status).toBe(400);
  });

  test("a provider failure is a 502 with its message", async () => {
    const f = await setup();
    const res = await f.call(OWNER, "GET", "/places/google:ChIJunknown");
    expect(res.status).toBe(502);
    expect(res.body.error).toContain("404");
  });
});
