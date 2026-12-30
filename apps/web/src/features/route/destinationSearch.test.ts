import { describe, expect, test } from "vite-plus/test";
import type { City, PlaceCity } from "../../data/cities.ts";
import { cityRows, exactRow, type Known } from "../cityRows.ts";
import { findDestinations } from "./destinationSearch.ts";

const destination = (id: string, name: string, localName: string | null = null, countryCode = "JP") => ({
  id,
  name,
  localName,
  localNameHidden: false,
  lang: localName ? "ja" : null,
  countryCode,
  lat: null,
  lng: null,
  timeZone: "Asia/Tokyo",
  reachKm: 130,
  currency: "EUR",
  travelMode: "transit" as const,
  picture: null,
  own: { reachKm: null, currency: null, travelMode: null },
});
const stop = (number: number, destinationId: string) => ({
  id: `s${number}`,
  number,
  destinationId,
  arriveDate: "2027-05-01",
  departDate: "2027-05-03",
  nights: 2,
  stays: [],
});

// Seoul → Osaka → Kyoto → Tokyo → Osaka, with Nara as a Day Trip from Osaka (no Stop).
const overview = {
  destinations: [
    destination("kyoto", "Kyoto", "京都"),
    destination("nara", "Nara", "奈良"),
    destination("osaka", "Osaka", "大阪"),
    destination("seoul", "Seoul", "서울", "KR"),
    destination("tokyo", "Tokyo", "東京"),
    destination("zurich", "Zürich", null, "CH"),
  ],
  stops: [stop(1, "seoul"), stop(2, "osaka"), stop(3, "kyoto"), stop(4, "tokyo"), stop(5, "osaka")],
};
const names = (text: string) => findDestinations(overview, text).map((k) => k.name);

describe("findDestinations", () => {
  test("an empty field lists every Destination, the latest Stop first", () => {
    expect(names("")).toEqual(["Osaka", "Tokyo", "Kyoto", "Seoul", "Nara", "Zürich"]);
  });

  test("names that start with the text come before names that only contain it", () => {
    expect(names("kyo")).toEqual(["Kyoto", "Tokyo"]);
    // Contains-only matches keep the latest Stop first.
    expect(names("o")).toEqual(["Osaka", "Tokyo", "Kyoto", "Seoul"]);
  });

  test("matches local names, without accents or case", () => {
    expect(names("大")).toEqual(["Osaka"]);
    expect(names("ZURI")).toEqual(["Zürich"]);
    expect(names("x")).toEqual([]);
  });

  test("says which Stops are at the Destination", () => {
    const [osaka] = findDestinations(overview, "osa");
    expect(osaka).toMatchObject({ id: "osaka", localName: "大阪", detail: "Stops 2 and 5" });
    expect(findDestinations(overview, "kyoto")[0]!.detail).toBe("Stop 3");
    expect(findDestinations(overview, "nara")[0]!.detail).toBe("In this Trip");
  });
});

const city = (name: string, countryCode: string, localName: string | null = null): City => ({
  name,
  localName,
  lang: null,
  countryCode,
  country: countryCode,
  region: null,
  lat: 0,
  lng: 0,
  timeZone: "UTC",
  population: 1,
});
const place = (name: string, countryCode: string | null): PlaceCity => ({
  ref: `google:${name}`,
  name,
  place: null,
  countryCode,
});
const known = (name: string, countryCode: string | null): Known => ({
  id: name,
  name,
  localName: null,
  lang: null,
  countryCode,
  detail: "Stop 1",
});
const label = (row: ReturnType<typeof cityRows>[number]) =>
  "known" in row
    ? `trip:${row.known.name}`
    : "city" in row
      ? `city:${row.city.name}`
      : `google:${row.place.name}`;

describe("cityRows", () => {
  test("lists the Trip's Destinations, then the list's cities, then Google's places", () => {
    const rows = cityRows([known("Osaka", "JP")], [city("Osasco", "BR")], [place("Osakikamijima", "JP")]);
    expect(rows.map(label)).toEqual(["trip:Osaka", "city:Osasco", "google:Osakikamijima"]);
  });

  test("a city that is already a Destination shows once, as the Destination", () => {
    const rows = cityRows(
      [known("Osaka", "JP"), known("Hakone", null)],
      [city("Ōsaka", "JP"), city("Osaka", "US"), city("Hakone", "JP")],
      [place("Osaka", "JP"), place("Hakone", "JP")],
    );
    expect(rows.map(label)).toEqual(["trip:Osaka", "trip:Hakone", "city:Osaka"]);
  });

  test("a Google place the list has shows once, as the list's city", () => {
    const rows = cityRows([], [city("Hakone", "JP")], [place("Hakone", "JP"), place("Hakone-Yumoto", "JP")]);
    expect(rows.map(label)).toEqual(["city:Hakone", "google:Hakone-Yumoto"]);
  });
});

describe("exactRow", () => {
  const rows = cityRows([known("Osaka", "JP")], [city("Busan", "KR", "부산")], [place("Pingyao", "CN")]);

  test("finds the option named exactly what was typed, in any of its names", () => {
    expect(label(exactRow(rows, "osaka")!)).toBe("trip:Osaka");
    expect(label(exactRow(rows, " 부산 ")!)).toBe("city:Busan");
    expect(label(exactRow(rows, "Pingyao")!)).toBe("google:Pingyao");
  });

  test("a start of a name is not exact", () => {
    expect(exactRow(rows, "Osa")).toBeUndefined();
    expect(exactRow(rows, "")).toBeUndefined();
  });
});
