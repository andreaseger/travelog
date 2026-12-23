import { describe, expect, test } from "bun:test";
import {
  convertMoney,
  currencyOfCountry,
  destinationAt,
  effectiveSettings,
  ownSettings,
  resolveSetting,
  shownLocalName,
  suggestSettings,
  type SuggestionDestination,
} from "../../src/rules/index.ts";

describe("settings that inherit", () => {
  test("nothing set: the built-in value, from all Trips", () => {
    expect(resolveSetting("reachKm", { allTrips: {}, trip: { reachKm: null }, stop: {} })).toEqual({
      value: 130,
      from: "allTrips",
      own: false,
      inherited: 130,
      inheritedFrom: "allTrips",
    });
  });

  test("the last level that sets it wins, and says what going back gives", () => {
    const levels = { allTrips: { reachKm: 100 }, trip: { reachKm: 200 }, stop: { reachKm: 0 } };
    // 0 km (the city only) is a value, not "nothing set".
    expect(resolveSetting("reachKm", levels)).toEqual({
      value: 0,
      from: "stop",
      own: true,
      inherited: 200,
      inheritedFrom: "trip",
    });
    expect(resolveSetting("reachKm", { ...levels, stop: {} })).toMatchObject({
      value: 200,
      from: "trip",
      own: false,
    });
    expect(resolveSetting("reachKm", { ...levels, trip: {}, stop: {} })).toMatchObject({
      value: 100,
      from: "allTrips",
    });
  });

  test("on the page for all Trips, going back gives the built-in value", () => {
    expect(resolveSetting("currency", { allTrips: { currency: "CHF" } })).toMatchObject({
      own: true,
      inherited: "EUR",
    });
  });

  test("a value the same as the inherited one isn't the level's own, but holds when that changes", () => {
    const vienna = { name: "Vienna", timeZone: "Europe/Vienna" };
    const trip = { home: vienna, localNames: ["zh-TW", "ja"], currency: "JPY" };
    const same = { allTrips: { localNames: ["ja", "zh-Hant"], currency: "EUR" }, trip };
    expect(resolveSetting("home", same)).toMatchObject({ value: vienna, own: false, from: "allTrips" });
    expect(ownSettings(same)).toEqual({ currency: "JPY" });
    // A Stop with its Trip's currency.
    expect(resolveSetting("currency", { ...same, stop: { currency: "JPY" } })).toMatchObject({
      own: false,
      from: "trip",
    });

    const berlin = { name: "Berlin", timeZone: "Europe/Berlin" };
    const moved = { ...same, allTrips: { ...same.allTrips, home: berlin } };
    expect(resolveSetting("home", moved)).toMatchObject({ value: vienna, own: true, inherited: berlin });
    // Half the same is not the same.
    const zone = { allTrips: { home: { ...vienna, timeZone: "Europe/Berlin" } }, trip };
    expect(resolveSetting("home", zone).own).toBe(true);
  });

  test("an empty list of local names is a choice of its own", () => {
    const levels = { allTrips: { localNames: ["ja"] }, trip: { localNames: [] } };
    expect(resolveSetting("localNames", levels)).toMatchObject({
      value: [],
      from: "trip",
      inherited: ["ja"],
    });
    expect(effectiveSettings(levels).localNames).toEqual([]);
  });
});

describe("local names", () => {
  const osaka = { localName: "大阪" };
  test("only in a language that is on, whatever the tag looks like", () => {
    expect(shownLocalName(osaka, "ja", [])).toBeNull();
    expect(shownLocalName(osaka, "ja", ["ko"])).toBeNull();
    expect(shownLocalName(osaka, "ja-JP", ["ko", "ja"])).toBe("大阪");
    expect(shownLocalName({ localName: "臺北" }, "zh-TW", ["zh-Hans"])).toBeNull();
    expect(shownLocalName({ localName: "臺北" }, "zh-TW", ["zh-Hant"])).toBe("臺北");
  });
  test("a place can hide its own; one in no known language goes with any", () => {
    expect(shownLocalName({ ...osaka, localNameHidden: true }, "ja", ["ja"])).toBeNull();
    expect(shownLocalName(osaka, null, ["ko"])).toBe("大阪");
    expect(shownLocalName(osaka, null, [])).toBeNull();
  });
});

test("a place takes the settings of the Destination it is kept with, else of the closest that reaches it", () => {
  const osaka = { id: "osaka", lat: 34.69, lng: 135.5, reachKm: 130 };
  const kyoto = { id: "kyoto", lat: 35.01, lng: 135.77, reachKm: 130 };
  const at = (lat: number | null, lng: number | null, destinationId: string | null = null) =>
    destinationAt({ lat, lng, destinationId }, [osaka, kyoto])?.id;
  expect(at(35, 135.7)).toBe("kyoto");
  expect(at(35, 135.7, "osaka")).toBe("osaka");
  expect(at(43.06, 141.35)).toBeUndefined();
  expect(at(null, null)).toBeUndefined();
});

test("money converts through the euro, in each currency's own minor units", () => {
  const rates: Record<string, number> = { JPY: 160, KRW: 1600, KWD: 0.32 };
  const convert = (amount: number, from: string, to: string) =>
    convertMoney(amount, from, to, (currency) => rates[currency]);
  expect(convert(1600, "JPY", "EUR")).toBeCloseTo(1000);
  expect(convert(1000, "EUR", "JPY")).toBeCloseTo(1600);
  expect(convert(160, "JPY", "KRW")).toBeCloseTo(1600);
  expect(convert(1000, "EUR", "KWD")).toBeCloseTo(3200);
  expect(convert(5, "USD", "USD")).toBe(5);
  expect(convert(5, "USD", "EUR")).toBeNull();
});

describe("the suggestion for a new country", () => {
  const languages: Record<string, string> = { JP: "ja", KR: "ko", FR: "fr" };
  const place = (name: string, countryCode: string, extra: Partial<SuggestionDestination> = {}) => ({
    id: name.toLowerCase(),
    name,
    countryCode,
    currency: "EUR",
    ownCurrency: false,
    ...extra,
  });
  const suggest = (destinations: SuggestionDestination[], extra = {}) =>
    suggestSettings({
      destinations,
      localNames: [],
      dismissed: [],
      languageOf: (cc) => languages[cc] ?? null,
      currencyOf: currencyOfCountry,
      ...extra,
    });
  const seoul = place("Seoul", "KR");
  const osaka = place("Osaka", "JP");

  test("names and currency of the first country that needs them", () => {
    expect(suggest([place("Paris", "FR"), osaka, seoul])).toEqual({
      countryCode: "JP",
      language: "ja",
      currency: "JPY",
      destinations: [{ id: "osaka", name: "Osaka" }],
      wholeTrip: false,
    });
    expect(suggest([osaka, place("Kyoto", "JP"), osaka])).toMatchObject({
      destinations: [{ name: "Osaka" }, { name: "Kyoto" }],
      wholeTrip: true,
    });
  });

  test("only what isn't set yet, and nothing once turned down", () => {
    expect(suggest([osaka], { localNames: ["ja"] })).toMatchObject({ language: null, currency: "JPY" });
    expect(suggest([{ ...osaka, currency: "JPY" }])).toMatchObject({ language: "ja", currency: null });
    // Another currency picked for the Stop on purpose is left alone.
    expect(suggest([{ ...osaka, currency: "USD", ownCurrency: true }], { localNames: ["ja"] })).toBeNull();
    expect(suggest([osaka, seoul], { dismissed: ["JP"] })).toMatchObject({ countryCode: "KR" });
    expect(suggest([osaka], { dismissed: ["JP"] })).toBeNull();
    expect(suggest([place("Paris", "FR")])).toBeNull();
  });

  test("a Stop added later in an accepted country only needs the currency", () => {
    const accepted = { ...osaka, currency: "JPY", ownCurrency: true };
    expect(
      suggest([seoul, accepted, place("Kyoto", "JP")], { localNames: ["ja", "ko"], dismissed: ["KR"] }),
    ).toEqual({
      countryCode: "JP",
      language: null,
      currency: "JPY",
      destinations: [{ id: "kyoto", name: "Kyoto" }],
      wholeTrip: false,
    });
  });
});
