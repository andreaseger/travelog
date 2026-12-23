import { expect, test } from "vite-plus/test";
import { contrast, transitGeoJson, visibleOn } from "./transit.ts";

const light = { land: "#EDEDED", ink: "#111111", muted: "#5A5A5A" };
const dark = { land: "#1F1F1F", ink: "#EDEDED", muted: "#A8A8A8" };

test("a line keeps its colour unless the ground swallows it", () => {
  expect(visibleOn("#e5171f", light.land, light.ink)).toBe("#e5171f");
  for (const { colour, on } of [
    { colour: "#ffff00", on: light },
    { colour: "#ffffff", on: light },
    { colour: "#10069f", on: dark },
  ]) {
    const seen = visibleOn(colour, on.land, on.ink);
    expect(seen).not.toBe(colour);
    expect(contrast(seen, on.land)).toBeGreaterThanOrEqual(2);
  }
});

test("a line without a colour is grey, and the ref can be read on every line", () => {
  const line = { mode: "tram" as const, name: null, paths: [] };
  const { features } = transitGeoJson(
    [
      { ...line, ref: "1", colour: null },
      { ...line, ref: "2", colour: "#ffcc00" },
      { ...line, ref: null, colour: "#522886" },
    ],
    light,
  );
  expect(features[0]!.properties).toEqual({ ref: "1", colour: light.muted, onIt: "#ffffff" });
  for (const { properties } of features)
    expect(contrast(properties.colour, properties.onIt)).toBeGreaterThan(4.5);
});
