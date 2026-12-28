import { expect, test } from "bun:test";
import { maybeSamePlace } from "../../src/rules/index.ts";

const at = (name: string, lat = 34.689, lng = 135.8398) => ({ name, lat, lng });

test("two spellings at one spot are asked about", () => {
  expect(maybeSamePlace(at("Todai-ji"), at("Tōdai-ji", 34.6891))).toBe(true);
  expect(maybeSamePlace(at("Kasuga Taisha"), at("Kasugataisha Shrine", 34.6892))).toBe(true);
  expect(maybeSamePlace(at("Harbour Fish Market"), at("Harbour Market"))).toBe(true);
});

test("neighbours aren't, even when both are a market or a tower", () => {
  expect(maybeSamePlace(at("Sky Deck"), at("Concert Hall"))).toBe(false);
  expect(maybeSamePlace(at("Fish Market"), at("Flower Market"))).toBe(false);
});

test("the same name may be farther apart, but not in another town", () => {
  expect(maybeSamePlace(at("Summer Palace"), at("Summer Palace", 34.7))).toBe(true);
  expect(maybeSamePlace(at("Summer Palace"), at("Summer Palace", 34.8))).toBe(false);
  expect(maybeSamePlace(at("Summer Palace"), { name: "Summer Palace", lat: null, lng: null })).toBe(false);
});
