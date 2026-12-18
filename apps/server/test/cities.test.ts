import { describe, expect, test } from "bun:test";
import { type City, cityIndex, fold } from "../src/services/cities.ts";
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
});
