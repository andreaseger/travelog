import { describe, expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { type FakePlaces, fakePlaces } from "../src/integrations/fakes.ts";
import { IntegrationError } from "../src/integrations/types.ts";
import { fold } from "@travelog/domain/rules";
import { type City, type CitySearch, cityIndex } from "../src/services/cities.ts";
import { makeApp } from "./helpers.ts";

describe("GET /places/cities, on the bundled GeoNames list", () => {
  const { call, app } = makeApp();
  const search = async (q: string) => {
    const res = await call<{ cities: City[] }>("u1", "GET", `/places/cities?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(200);
    return res.body.cities;
  };

  test("ranks Osaka above smaller places starting with Osa, with all a Destination needs", async () => {
    const cities = await search("osa");
    expect(cities.length).toBeGreaterThan(1);
    expect(cities.length).toBeLessThanOrEqual(10);
    expect(cities[0]).toMatchObject({
      name: "Osaka",
      localName: "大阪",
      lang: "ja",
      countryCode: "JP",
      country: "Japan",
      region: "Osaka",
      timeZone: "Asia/Tokyo",
    });
    expect(cities[0]!.lat).toBeCloseTo(34.69, 1);
    expect(cities[0]!.lng).toBeCloseTo(135.5, 1);
    const populations = cities.map((c) => c.population);
    expect(populations).toEqual(populations.toSorted((a, b) => b - a));
  });

  test("finds Zürich without the umlaut, and Osaka and Busan by their local names", async () => {
    expect((await search("zurich"))[0]).toMatchObject({ countryCode: "CH", timeZone: "Europe/Zurich" });
    expect((await search("大阪"))[0]?.name).toBe("Osaka");
    expect((await search("부산"))[0]).toMatchObject({ name: "Busan", localName: "부산", lang: "ko" });
  });

  test("tells same-named cities apart by region", async () => {
    const portlands = (await search("portland")).filter((c) => c.name === "Portland");
    expect(portlands.slice(0, 2).map((c) => c.region)).toEqual(["Oregon", "Maine"]);
  });

  test("knows the city and time zone of a spot, for making an area a Stop", async () => {
    const near = (at: string) =>
      call<{ city: City | null; timeZone: string | null }>("u1", "GET", `/places/cities/near?at=${at}`);
    expect((await near("34.6851,135.8431")).body).toMatchObject({
      city: { name: "Nara", localName: "奈良", countryCode: "JP" },
      timeZone: "Asia/Tokyo",
    });
    expect((await near("43.6,90.2")).body).toMatchObject({ city: null, timeZone: "Asia/Urumqi" });
    expect((await near("nowhere")).status).toBe(400);
  });

  test("needs a signed-in user", async () => {
    expect((await app.request("/api/places/cities?q=osa")).status).toBe(401);
  });
});

const city = (name: string, population: number, localName: string | null = null): City => ({
  name,
  localName,
  lang: null,
  countryCode: "XX",
  country: "X",
  region: null,
  lat: 0,
  lng: 0,
  timeZone: "UTC",
  population,
});

describe("city search", () => {
  test("fold drops accents, case and punctuation", () => {
    expect(fold("Zürich")).toBe("zurich");
    expect(fold("  Xi'an ")).toBe("xi an");
    expect(fold("Ho-Chi-Minh")).toBe("ho chi minh");
    expect(fold("Łódź")).toBe("lodz");
    expect(fold("İzmir")).toBe("izmir");
    expect(fold("大阪")).toBe("大阪");
  });

  test("a city named exactly what was typed makes the list even when bigger matches fill it", () => {
    const index = cityIndex([city("Bathinda", 300), city("Bathurst", 200), city("Bath", 100)]);
    expect(index.search("bath", 2).map((c) => c.name)).toEqual(["Bathinda", "Bath"]);
    expect(index.search("bat", 2).map((c) => c.name)).toEqual(["Bathinda", "Bathurst"]);
    expect(index.search("   ")).toEqual([]);
  });

  test("a place goes by the closest city, where a big one counts from farther away", () => {
    const at = (name: string, population: number, lat: number, lng: number) => ({
      ...city(name, population),
      lat,
      lng,
    });
    const index = cityIndex([
      at("Metropolis", 8_000_000, 35, 135),
      at("Ward", 250_000, 35.05, 135),
      at("Next town", 30_000, 35.22, 135),
      at("Fiji town", 50_000, -17, 179.95),
    ]);
    expect(index.near(35.05, 135)?.name).toBe("Metropolis");
    expect(index.near(35.23, 135)?.name).toBe("Next town");
    expect(index.near(36, 135)).toBeNull();
    // Across the date line.
    expect(index.near(-17, -179.95)?.name).toBe("Fiji town");
  });
});

describe("Google's city suggestions, when the bundled list misses a place", () => {
  const google = () =>
    fakePlaces([
      {
        ref: "google:pingyao",
        name: "Pingyao",
        localNames: { "zh-CN": "平遥县" },
        address: "Jinzhong, Shanxi, China",
        countryCode: "CN",
        location: { lat: 37.2, lng: 112.18 },
        types: ["locality", "political"],
      },
      // Not a Destination: Autocomplete is limited to towns, districts, areas and natural features.
      {
        ref: "google:pingyao-wall",
        name: "Pingyao City Wall",
        address: "Pingyao, Jinzhong, Shanxi, China",
        location: { lat: 37.2, lng: 112.18 },
        types: ["tourist_attraction"],
      },
      {
        ref: "google:hallstatt",
        name: "Hallstatt",
        localNames: { de: "Hallstatt" },
        address: "Austria",
        countryCode: "AT",
        location: { lat: 47.56, lng: 13.65 },
        types: ["locality", "political"],
      },
    ]);
  const setup = (places: FakePlaces | null = google()) => {
    const t = makeApp({}, {}, { places });
    const search = async (q: string, session: string | null = "s1") => {
      const query = new URLSearchParams({ q, ...(session ? { session } : {}) });
      const res = await t.call<CitySearch>("u1", "GET", `/places/cities?${query}`);
      expect(res.status).toBe(200);
      return res.body;
    };
    return { ...t, places, search };
  };

  test("Pingyao comes from Google, after the bundled cities that start with Pingy", async () => {
    const { search, places } = setup();
    const found = await search("Pingy");
    expect(found.cities.map((c) => c.name)).toEqual(["Pingyin", "Pingyi"]);
    expect(found.places).toEqual([
      { ref: "google:pingyao", name: "Pingyao", place: "Jinzhong, Shanxi, China", countryCode: "CN" },
    ]);
    expect(found.note).toBeNull();
    expect(places!.calls).toEqual([{ method: "autocomplete", arg: "Pingy" }]);
  });

  test("Google isn't asked when the list has a good match, for short input or without a session", async () => {
    const { search, places } = setup();
    expect((await search("Osaka")).places).toEqual([]); // named exactly
    expect((await search("Osa")).places).toEqual([]); // plenty of cities start with it
    expect((await search("Ha")).places).toEqual([]); // too short
    expect((await search("Hallst", null)).places).toEqual([]); // no session: list only
    expect(places!.calls).toEqual([]);
    expect((await search("Hallst")).places.map((p) => p.name)).toEqual(["Hallstatt"]);
  });

  test("picking Pingyao fills in the country, coordinates, time zone and local name", async () => {
    const { call, places } = setup();
    const res = await call<City>(
      "u1",
      "GET",
      "/places/cities/google:pingyao?name=Pingyao&country=CN&session=s1",
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      name: "Pingyao",
      localName: "平遥县",
      lang: "zh-Hans",
      countryCode: "CN",
      country: "China",
      region: null,
      lat: 37.2,
      lng: 112.18,
      timeZone: "Asia/Shanghai",
      population: 0,
      placeRef: "google:pingyao",
    });
    // One Place Details Essentials lookup.
    expect(places!.calls).toEqual([{ method: "area", arg: "google:pingyao" }]);
    // A local name that is just the English one is left out.
    const hallstatt = await call<City>(
      "u1",
      "GET",
      "/places/cities/google:hallstatt?name=Hallstatt&country=AT",
    );
    expect(hallstatt.body).toMatchObject({ localName: null, lang: null, timeZone: "Europe/Vienna" });
  });

  test("a Destination made from Google's Pingyao keeps the place ref", async () => {
    const { call, db } = setup();
    const trip = (
      await call("u1", "POST", "/trips", { name: "China", startDate: "2027-05-01", endDate: "2027-05-20" })
    ).body;
    const city = (await call<City>("u1", "GET", "/places/cities/google:pingyao?name=Pingyao&country=CN"))
      .body;
    const { placeRef, lat, lng, timeZone, countryCode, localName, lang } = city;
    const created = await call("u1", "POST", `/trips/${trip.id}/destinations`, {
      name: "Pingyao",
      placeRef,
      lat,
      lng,
      timeZone,
      countryCode,
      localName,
      lang,
    });
    expect(created.status).toBe(201);
    const row = () =>
      db.select().from(schema.destination).where(eq(schema.destination.id, created.body.id)).get()!;
    expect(row().placeRef).toBe("google:pingyao");
    expect(Date.parse(row().coordsFetchedAt!)).toBeGreaterThan(Date.now() - 60_000);
  });

  test("without a place provider there are no Google suggestions", async () => {
    const { search, call } = setup(null);
    expect(await search("Pingy")).toMatchObject({ places: [], note: null });
    expect((await call("u1", "GET", "/places/cities/google:pingyao?name=Pingyao")).status).toBe(503);
  });

  test("a Google error still returns the bundled cities, with a note", async () => {
    const places = google();
    places.autocomplete = async () => {
      throw new IntegrationError("Google Places answered 429: quota", 502, 429);
    };
    const found = await setup(places).search("Pingy");
    expect(found.cities.map((c) => c.name)).toEqual(["Pingyin", "Pingyi"]);
    expect(found.places).toEqual([]);
    expect(found.note).toContain("daily limit");
  });
});
