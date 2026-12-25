import { describe, expect, test } from "bun:test";
import { createFrankfurter } from "../src/integrations/frankfurter.ts";
import { createGooglePlaces } from "../src/integrations/google-places.ts";
import { createGoogleRoutes } from "../src/integrations/google-routes.ts";

// The real adapters against a recording fetch: what we send (URL, field mask, body) and how we read
// the documented response shapes. No network.

type Sent = { url: string; method: string; headers: Record<string, string>; body: any };

function recorder(answer: (req: Sent) => { status?: number; json: unknown }) {
  const sent: Sent[] = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const req: Sent = {
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : null,
    };
    sent.push(req);
    const { status = 200, json } = answer(req);
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  return { sent, fetchFn };
}

describe("Google Places adapter", () => {
  test("text search sends a minimal field mask and a location bias", async () => {
    const { sent, fetchFn } = recorder(() => ({
      json: {
        places: [
          {
            id: "ChIJabc",
            displayName: { text: "Jogyesa", languageCode: "en" },
            formattedAddress: "55 Ujeongguk-ro, Seoul",
            location: { latitude: 37.57, longitude: 126.98 },
            types: ["buddhist_temple"],
          },
        ],
      },
    }));
    const places = createGooglePlaces("KEY", fetchFn);
    expect(await places.search("jogyesa", { lat: 37.5, lng: 127 })).toEqual([
      {
        ref: "google:ChIJabc",
        name: "Jogyesa",
        address: "55 Ujeongguk-ro, Seoul",
        location: { lat: 37.57, lng: 126.98 },
        types: ["buddhist_temple"],
      },
    ]);
    expect(sent[0]).toMatchObject({
      url: "https://places.googleapis.com/v1/places:searchText",
      method: "POST",
      headers: {
        "x-goog-api-key": "KEY",
        "x-goog-fieldmask":
          "places.id,places.displayName,places.formattedAddress,places.location,places.types",
      },
      body: {
        textQuery: "jogyesa",
        locationBias: { circle: { center: { latitude: 37.5, longitude: 127 }, radius: 15000 } },
      },
    });
  });

  test("details with hours, a session and a language; a vanished place has no coordinates", async () => {
    const { sent, fetchFn } = recorder((req) =>
      req.url.includes("gone")
        ? { status: 404, json: { error: { code: 404, message: "Not found", status: "NOT_FOUND" } } }
        : {
            json: {
              id: "ChIJabc",
              displayName: { text: "조계사" },
              location: { latitude: 37.57, longitude: 126.98 },
              types: ["buddhist_temple"],
              primaryType: "buddhist_temple",
              regularOpeningHours: {
                periods: [{ open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 0 } }],
                weekdayDescriptions: ["Monday: 9:00 AM – 6:00 PM"],
              },
            },
          },
    );
    const places = createGooglePlaces("KEY", fetchFn);
    const details = await places.details("google:ChIJabc", { language: "ko", session: "s1" });
    expect(details).toMatchObject({
      ref: "google:ChIJabc",
      name: "조계사",
      primaryType: "buddhist_temple",
      address: null,
      openingHours: {
        weekdayDescriptions: ["Monday: 9:00 AM – 6:00 PM"],
        periods: [{ open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 0 } }],
      },
    });
    expect(sent[0]!.url).toBe(
      "https://places.googleapis.com/v1/places/ChIJabc?languageCode=ko&sessionToken=s1",
    );
    expect(sent[0]!.headers["x-goog-fieldmask"]).toContain("regularOpeningHours");

    expect(await places.coordinates("google:gone")).toBeNull();
    expect(sent[1]!.headers["x-goog-fieldmask"]).toBe("id,location");
    const wrongProvider = await places.details("amap:B0FF").catch((err: Error) => err.message);
    expect(wrongProvider).toBe("Not a Google place: amap:B0FF");
  });

  test("a place in mainland China comes with GPS coordinates", async () => {
    const { fetchFn } = recorder(() => ({
      json: { id: "x", location: { latitude: 31.239947, longitude: 121.49971 } },
    }));
    const at = await createGooglePlaces("KEY", fetchFn).coordinates("google:x");
    expect(at!.lat).toBeCloseTo(31.2419464, 5);
    expect(at!.lng).toBeCloseTo(121.4952604, 5);
  });
});

describe("Google Routes adapter", () => {
  test("groups pairs by origin, reads durations, and treats missing routes as null", async () => {
    const { sent, fetchFn } = recorder((req) => ({
      json: req.body.destinations.map((_: unknown, i: number) =>
        i === 1
          ? { originIndex: 0, destinationIndex: 1, status: {}, condition: "ROUTE_NOT_FOUND" }
          : {
              originIndex: 0,
              destinationIndex: i,
              status: {},
              condition: "ROUTE_EXISTS",
              distanceMeters: 1200,
              duration: "601s",
            },
      ),
    }));
    const routes = createGoogleRoutes("KEY", fetchFn);
    const a = { lat: 1, lng: 1 };
    const b = { lat: 2, lng: 2 };
    const c = { lat: 3, lng: 3 };
    const departAt = new Date("2027-01-05T00:00:00Z");
    const results = await routes.durations(
      [
        { from: a, to: b, departAt },
        { from: a, to: c, departAt },
        { from: b, to: c, departAt },
      ],
      "transit",
    );
    expect(results).toEqual([{ minutes: 11, meters: 1200 }, null, { minutes: 11, meters: 1200 }]);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      url: "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix",
      headers: {
        "x-goog-fieldmask": "originIndex,destinationIndex,status,condition,distanceMeters,duration",
      },
      body: { travelMode: "TRANSIT", departureTime: "2027-01-05T00:00:00.000Z" },
    });
    expect(sent[0]!.body.destinations).toHaveLength(2);

    await routes.durations([{ from: a, to: b, departAt }], "walk");
    expect(sent[2]!.body.travelMode).toBe("WALK");
    expect(sent[2]!.body.departureTime).toBeUndefined();
  });

  test("asks for spots in mainland China where Google's map has them", async () => {
    const { sent, fetchFn } = recorder(() => ({ json: [] }));
    const tower = { lat: 31.2419464, lng: 121.4952604 };
    await createGoogleRoutes("KEY", fetchFn).durations([{ from: tower, to: { lat: 1, lng: 1 } }], "walk");
    const { latitude, longitude } = sent[0]!.body.origins[0].waypoint.location.latLng;
    expect(latitude).toBeCloseTo(31.239947, 5);
    expect(longitude).toBeCloseTo(121.49971, 5);
  });
});

describe("Frankfurter adapter", () => {
  test("asks for the week up to the date and takes the last rate on or before it", async () => {
    const { sent, fetchFn } = recorder(() => ({
      json: [
        { date: "2024-01-11", base: "EUR", quote: "KRW", rate: 1430 },
        { date: "2024-01-12", base: "EUR", quote: "KRW", rate: 1438.73 },
        { date: "2024-01-12", base: "EUR", quote: "JPY", rate: 159.17 },
      ],
    }));
    const rates = await createFrankfurter(fetchFn).eurRates("2024-01-13", ["KRW", "JPY", "EUR"]);
    expect(rates).toEqual({
      KRW: { rate: 1438.73, date: "2024-01-12" },
      JPY: { rate: 159.17, date: "2024-01-12" },
    });
    expect(sent[0]!.url).toBe(
      "https://api.frankfurter.dev/v2/rates?from=2024-01-06&to=2024-01-13&base=EUR&quotes=KRW%2CJPY",
    );
  });
});
