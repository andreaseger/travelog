import { describe, expect, it } from "vite-plus/test";
import { ownText, sortLanguages, suggestionText } from "./settingText.ts";

describe("settings in words", () => {
  it("lists only what a level sets itself, even when that is nothing", () => {
    expect(
      ownText({ reachKm: 200, currency: "JPY", dayStart: null, localNames: ["ja", "ko", "zh-Hant"] }),
    ).toEqual([
      "new prices in JPY",
      "local names Japanese, Korean and Traditional Chinese",
      "day trip distance 200 km",
    ]);
    expect(ownText({ localNames: [], reachKm: 0, travelMode: "taxi" })).toEqual([
      "local names none",
      "day trip distance city only",
      "travel mode taxi",
    ]);
  });

  it("orders languages the same however they were switched on", () => {
    expect(sortLanguages(["th", "zh-TW", "ko", "ja-JP", "ja"])).toEqual(["ja", "ko", "zh-Hant", "th"]);
  });

  it("asks in one sentence, naming the Stops only when the currency is for them", () => {
    const s = { countryCode: "JP", language: "ja", currency: "JPY", wholeTrip: false };
    const destinations = [{ id: "o", name: "Osaka" }];
    expect(suggestionText({ ...s, destinations }, "Asia")).toBe(
      "Show Japanese names and use Japanese yen in Osaka?",
    );
    expect(suggestionText({ ...s, destinations, wholeTrip: true }, "Asia")).toBe(
      "Show Japanese names and use Japanese yen in Asia?",
    );
    expect(suggestionText({ ...s, destinations, currency: null }, "Asia")).toBe(
      "Show Japanese names in Asia?",
    );
  });
});
