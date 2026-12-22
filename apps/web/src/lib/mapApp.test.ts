import { describe, expect, test } from "vite-plus/test";
import { mapLinks } from "./mapApp.ts";

const SENSOJI = { name: "Senso-ji", lat: 35.7148, lng: 139.7967, placeRef: "google:ChIJ8T1" };
const query = (href: string) => Object.fromEntries(new URL(href).searchParams);

describe("links to the phone's map app", () => {
  test("Google: the coordinates, the place id when there is one, and the Hop's mode", () => {
    const { directions, place } = mapLinks("google");
    expect(directions(SENSOJI, "walk").href).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?/);
    expect(query(directions(SENSOJI, "walk").href)).toEqual({
      api: "1",
      destination: "35.7148,139.7967",
      destination_place_id: "ChIJ8T1",
      travelmode: "walking",
    });
    expect(query(place({ ...SENSOJI, placeRef: "osm:N1" }).href)).toEqual({
      api: "1",
      query: "35.7148,139.7967",
    });
    expect(query(place({ name: "Try sannakji", address: "Noryangjin, Seoul" }).href).query).toBe(
      "Try sannakji, Noryangjin, Seoul",
    );
  });

  test("Amap: longitude first, marked as GPS coordinates", () => {
    expect(query(mapLinks("amap").directions(SENSOJI, "transit").href)).toMatchObject({
      to: "139.7967,35.7148,Senso-ji",
      mode: "bus",
      coordinate: "wgs84",
    });
  });

  test("the phone's own choice: a geo link with the name, in the same tab", () => {
    expect(mapLinks("system").place({ ...SENSOJI, name: "Bar (upstairs)" })).toEqual({
      href: "geo:35.7148,139.7967?q=35.7148,139.7967(Bar%20upstairs)",
    });
  });
});
