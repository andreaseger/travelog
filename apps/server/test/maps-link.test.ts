import { describe, expect, test } from "bun:test";
import { fakeFetch } from "../src/integrations/fakes.ts";
import { parseMapsLink, resolveLinkWithSearch, resolveMapsLink } from "../src/integrations/maps-link.ts";
import { IntegrationError } from "../src/integrations/types.ts";

const target = (url: string) => {
  const parsed = parseMapsLink(url);
  if (parsed?.kind !== "target") throw new Error(`not a target: ${url}`);
  return parsed.target;
};

describe("parseMapsLink", () => {
  test("a place page gives the place id, its own pin (not the viewport) and its name", () => {
    expect(
      target(
        "https://www.google.com/maps/place/Tsukiji+Outer+Market/@35.6654,139.7680,17z/data=!3m1!4b1!4m6!3m5!1s0x60188be1c4e0f1a5:0x1d4f6d7f3f2b3d1c!8m2!3d35.6654861!4d139.7706668!16s%2Fm%2F0b6ld0!19sChIJ3Xm9yeKLGGARLJ0ZAOB9x9o?entry=ttu",
      ),
    ).toEqual({
      ref: "google:ChIJ3Xm9yeKLGGARLJ0ZAOB9x9o",
      location: { lat: 35.6654861, lng: 139.7706668 },
      name: "Tsukiji Outer Market",
    });
  });

  test("an older place page without an id keeps the name and pin for a search", () => {
    expect(
      target(
        "https://www.google.co.jp/maps/place/%E6%B8%85%E6%B0%B4%E5%AF%BA/@34.9948561,135.7850463,17z/data=!4m6!3m5!1s0x600108d0d0f0e3b7:0x9b5dc4e7b2c5c6b0!8m2!3d34.9948561!4d135.7850463",
      ),
    ).toEqual({ location: { lat: 34.9948561, lng: 135.7850463 }, name: "清水寺" });
  });

  test("search links with query_place_id, and ?q=place_id:", () => {
    expect(
      target(
        "https://www.google.com/maps/search/?api=1&query=Gyeongbokgung%20Palace&query_place_id=ChIJod7tSseifDUR9hXHLFNGMIs",
      ),
    ).toEqual({ ref: "google:ChIJod7tSseifDUR9hXHLFNGMIs", name: "Gyeongbokgung Palace" });
    expect(target("https://maps.google.com/?q=place_id:ChIJod7tSseifDUR9hXHLFNGMIs")).toEqual({
      ref: "google:ChIJod7tSseifDUR9hXHLFNGMIs",
    });
  });

  test("plain coordinates: ?q=lat,lng, ll= and a bare map view", () => {
    expect(target("https://maps.google.com/?q=35.6586,139.7454")).toEqual({
      location: { lat: 35.6586, lng: 139.7454 },
    });
    expect(target("https://maps.google.com/maps?ll=37.5512,126.9882&z=15")).toEqual({
      location: { lat: 37.5512, lng: 126.9882 },
    });
    expect(target("https://www.google.com/maps/@37.5796,126.977,15z")).toEqual({
      location: { lat: 37.5796, lng: 126.977 },
    });
  });

  test("a coordinate-only place name is not taken as a name", () => {
    expect(
      target(
        "https://www.google.com/maps/place/35%C2%B039'31.0%22N+139%C2%B044'43.4%22E/@35.6586,139.7454,17z/data=!3m1!4b1!4m4!3m3!8m2!3d35.6586!4d139.7454",
      ),
    ).toEqual({ location: { lat: 35.6586, lng: 139.7454 } });
  });

  test("a search text is a name", () => {
    expect(target("https://maps.google.com/?q=Tokyo+Tower")).toEqual({ name: "Tokyo Tower" });
    expect(target("https://www.google.com/maps/search/ramen+near+Namba/@34.66,135.50,15z")).toEqual({
      name: "ramen near Namba",
      location: { lat: 34.66, lng: 135.5 },
    });
  });

  test("short links need their redirect followed; the consent page is unwrapped", () => {
    expect(parseMapsLink("https://maps.app.goo.gl/x7bQ2nKz9pWcA1Ff8")).toEqual({
      kind: "short",
      url: "https://maps.app.goo.gl/x7bQ2nKz9pWcA1Ff8",
    });
    expect(parseMapsLink("https://goo.gl/maps/Ab12Cd34")?.kind).toBe("short");
    expect(
      target(
        "https://consent.google.com/ml?continue=https://www.google.com/maps/place/Namsan/@37.55,126.99,15z&gl=AT",
      ),
    ).toEqual({ name: "Namsan", location: { lat: 37.55, lng: 126.99 } });
  });

  test("links that point at no place are null", () => {
    expect(parseMapsLink("https://www.google.com/maps/dir/Seoul/Busan")).toBeNull();
    expect(parseMapsLink("https://www.example.com/maps/place/x/@1,2,3z")).toBeNull();
    expect(parseMapsLink("https://www.google.com/search?q=ramen")).toBeNull();
    expect(parseMapsLink("https://goo.gl/abc")).toBeNull();
    expect(parseMapsLink("not a url")).toBeNull();
  });
});

describe("resolveMapsLink", () => {
  test("follows a short link's redirects with the given fetch", async () => {
    const fetchFn = fakeFetch({
      "https://maps.app.goo.gl/abc": "https://maps.app.goo.gl/def",
      "https://maps.app.goo.gl/def": "https://www.google.com/maps/place/Namsan/@37.55,126.99,15z",
    });
    expect(await resolveMapsLink("https://maps.app.goo.gl/abc", fetchFn)).toEqual({
      name: "Namsan",
      location: { lat: 37.55, lng: 126.99 },
    });
    expect(await resolveMapsLink("https://maps.app.goo.gl/unknown", fetchFn)).toBeNull();
  });
});

test("a link's pin and name count when the search for its place fails; a name alone doesn't", async () => {
  const busy = () => Promise.reject(new IntegrationError("busy"));
  const link = "https://www.google.com/maps/place/Jogyesa/@37.57,126.98,17z";
  expect(await resolveLinkWithSearch(link, fakeFetch({}), busy)).toEqual({
    name: "Jogyesa",
    location: { lat: 37.57, lng: 126.98 },
  });
  const named = resolveLinkWithSearch("https://maps.google.com/?q=Jogyesa", fakeFetch({}), busy);
  expect(await named.catch((err: Error) => err.message)).toBe("busy");
});

describe("mainland China, where Google's map is shifted", () => {
  const summary = (name: string, lat: number, lng: number) => ({
    ref: "osm:W1",
    name,
    address: null,
    location: { lat, lng },
    types: [],
  });
  const noFetch = fakeFetch({});

  test.each([
    "https://www.google.com/maps/place/x/@31.2,121.4,17z/data=!4m2!3m1!8m2!3d31.239947!4d121.499710",
    "https://www.google.com/maps/search/?api=1&query=31.239947,121.499710",
    "https://www.google.com/maps/@31.239947,121.499710,17z",
  ])("a pin comes back as GPS: %s", (url) => {
    const { lat, lng } = target(url).location!;
    expect(lat).toBeCloseTo(31.2419464, 5);
    expect(lng).toBeCloseTo(121.4952604, 5);
  });

  test("a named place is found again in open data, which has GPS coordinates", async () => {
    const tower = "https://www.google.com/maps/place/Pearl+Tower/data=!8m2!3d31.2396889!4d121.4997553";
    const found = await resolveLinkWithSearch(tower, noFetch, async () => [
      summary("Oriental Pearl Tower", 31.2419464, 121.4952604),
    ]);
    expect(found?.ref).toBe("osm:W1");
  });

  test("at the border the name tells which side is meant", async () => {
    // Google has Zhuhai's station where Macau is.
    const station = "https://www.google.com/maps/place/Zhuhai+Station/data=!8m2!3d22.2149453!4d113.5492275";
    const found = await resolveLinkWithSearch(station, noFetch, async () => [
      summary("Zhuhai", 22.2180959, 113.5439406),
    ]);
    expect(found?.ref).toBe("osm:W1");
    const macau = "https://www.google.com/maps/place/Ruins/data=!8m2!3d22.1976!4d113.5409";
    expect((await resolveMapsLink(macau, noFetch))?.location).toEqual({ lat: 22.1976, lng: 113.5409 });
  });
});
