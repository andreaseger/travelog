import { expect, test } from "vite-plus/test";
import { labelSides } from "./labels.ts";
import type { MapMarker } from "./types.ts";

/** At step 0 the world is 512 px wide, so a degree of longitude is about 1.4 px. */
const at = (id: string, lng: number, extra: Partial<MapMarker> = {}): MapMarker => ({
  id,
  kind: "idea",
  label: "Osaka Castle",
  position: { lat: 0, lng },
  ...extra,
});

test("a name goes to the right, to the left when that is taken, and is left out when both are", () => {
  const sides = labelSides([at("a", 0), at("b", 25), at("c", 160, { label: "Nara" })], 0);
  expect(sides.get("a")).toBe("left");
  expect(sides.get("b")).toBe("right");
  expect(sides.get("c")).toBe("right");
  expect(labelSides([at("a", -25), at("b", 0), at("c", 25)], 0).has("b")).toBe(false);
});

test("a Stop and what is selected always show their name; what stands back doesn't", () => {
  const crowd = [at("a", -25), at("b", 0), at("c", 25)];
  expect(labelSides(crowd, 0, ["b"]).has("b")).toBe(true);
  expect(labelSides([crowd[0]!, at("b", 0, { kind: "stop", number: 2 }), crowd[2]!], 0).has("b")).toBe(true);
  expect(labelSides([at("a", 0, { faded: true })], 0).size).toBe(0);
});
