import { expect, test } from "vite-plus/test";
import { labelSides } from "./labels.ts";
import type { LatLng, MapLine, MapMarker } from "./types.ts";

/** At step 0 the world is 512 px wide, so a degree of longitude is about 1.4 px. */
const at = (id: string, lng: number, extra: Partial<MapMarker> = {}): MapMarker => ({
  id,
  kind: "idea",
  label: "Osaka Castle",
  position: { lat: 0, lng },
  ...extra,
});

const stop = (id: string, lng: number, extra: Partial<MapMarker> = {}) =>
  at(id, lng, { kind: "stop", number: 1, nights: 2, label: `Stop ${id}`, ...extra });

test("a name goes to the first free side: right, left, below, above", () => {
  const sides = labelSides([at("a", 0), at("b", 25), at("c", 160, { label: "Nara" })], 0);
  expect(sides.get("a")).toBe("left");
  expect(sides.get("b")).toBe("right");
  expect(sides.get("c")).toBe("right");
  expect(labelSides([at("a", -25), at("b", 0), at("c", 25)], 0).get("b")).toBe("below");
});

test("a name stays off the lines while another side is free", () => {
  const line = (path: LatLng[]): MapLine => ({ id: "l", kind: "leg", status: "booked", path });
  const east = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 100 },
  ];
  expect(labelSides([at("a", 0)], 0, [], [line(east)]).get("a")).toBe("left");
  const west = [
    { lat: 0, lng: -100 },
    { lat: 0, lng: 100 },
  ];
  expect(labelSides([at("a", 0)], 0, [], [line(west)]).get("a")).toBe("below");
});

test("where there is room for one name, the selected Stop has it, then where you are, then the longer", () => {
  const names = (keep: string[], when?: "now") =>
    labelSides(
      [
        stop("short", 0, { nights: 1, when }),
        stop("long", 0.5, { nights: 9 }),
        ...[-40, -28, 28, 40].map((lng) => stop(`wall${lng}`, lng, { label: "A long name for a wall" })),
      ],
      0,
      keep,
    );
  expect(names([]).has("long")).toBe(true);
  expect(names([], "now").has("short")).toBe(true);
  expect(names(["short"]).has("short")).toBe(true);
});

test("no two names ever lie over each other", () => {
  const crowd = Array.from({ length: 30 }, (_, i) =>
    stop(`s${i}`, (i % 6) * 12, { position: { lat: Math.floor(i / 6) * 9, lng: (i % 6) * 12 } }),
  );
  const sides = labelSides(crowd, 0, ["s8"]);
  expect(sides.has("s8")).toBe(true);
  expect(sides.size).toBeLessThan(crowd.length);
});

test("what stands back shows no name", () => {
  expect(labelSides([at("a", 0, { faded: true })], 0).size).toBe(0);
});

test("a name stays clear of what lies on the map", () => {
  const taken = [
    { lat: 10, lng: 15 },
    { lat: -10, lng: 170 },
  ] as const;
  expect(labelSides([at("a", 0)], 0).get("a")).toBe("right");
  expect(labelSides([at("a", 0)], 0, [], [], [taken]).get("a")).toBe("left");
});
