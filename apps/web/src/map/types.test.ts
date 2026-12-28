import { expect, test } from "vite-plus/test";
import { isOn } from "./types.ts";

test("what is on the map goes by its edges, whose middle isn't the map's, and across the 180th meridian", () => {
  const area = { center: { lat: 21, lng: 170 }, span: 60, south: -40, north: 66 };
  expect(isOn(area, { lat: -37.8, lng: 145 })).toBe(true);
  expect(isOn(area, { lat: -41, lng: 145 })).toBe(false);
  expect(isOn(area, { lat: 0, lng: -165 })).toBe(true);
  expect(isOn(area, { lat: 0, lng: -155 })).toBe(false);
});
