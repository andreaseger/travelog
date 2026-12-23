import { expect, test } from "vite-plus/test";
import { stackStops } from "./stackStops.ts";
import type { MapMarker } from "./types.ts";

/** At step 0 the world is 512 px wide, so a degree of longitude is about 1.4 px. */
const stop = (id: string, lng: number, extra: Partial<MapMarker> = {}): MapMarker => ({
  id,
  kind: "stop",
  label: id,
  position: { lat: 0, lng },
  nights: 1,
  ...extra,
});

const order = (markers: MapMarker[], keep: string[] = []) => {
  const stacked = stackStops(markers, 0, keep);
  return [...stacked].sort(([, a], [, b]) => b.z - a.z).map(([id]) => id);
};

test("where you are lies on top, then what is selected, then the longer Stop", () => {
  const stops = [
    stop("short", 0),
    stop("long", 1, { nights: 9 }),
    stop("selected", 2),
    stop("here", 3, { when: "now" }),
  ];
  expect(order(stops, ["selected"])).toEqual(["here", "selected", "long", "short"]);
});

test("a tile that would be covered moves aside, one that is far enough stays", () => {
  const stacked = stackStops([stop("a", 0, { nights: 5 }), stop("b", 2), stop("c", 60)], 0);
  expect(stacked.get("a")).toMatchObject({ x: 0, y: 0, crowded: true });
  // 2 degrees are 2.8 px: moved on until the tiles are 20 px apart.
  expect(stacked.get("b")!.x).toBeCloseTo(20 - (2 / 360) * 512);
  expect(stacked.get("c")).toMatchObject({ x: 0, y: 0, crowded: false });
});

test("two Stops in the same city stand side by side", () => {
  const stacked = stackStops([stop("a", 0), stop("again", 0), stop("third", 0)], 0);
  const xs = [...stacked.values()].map((s) => s.x).sort((a, b) => a - b);
  expect(xs[1]! - xs[0]!).toBeGreaterThanOrEqual(20);
  expect(xs[2]! - xs[1]!).toBeGreaterThanOrEqual(20);
});

test("on a day the Stay stays where it is, above its Visits, which stand beside it", () => {
  const visit = (id: string, number: number, extra: Partial<MapMarker> = {}): MapMarker => ({
    ...stop(id, 0),
    kind: "visit",
    number,
    ...extra,
  });
  const markers = [
    visit("done", 1, { kind: "done" }),
    visit("later", 3),
    visit("next", 2, { kind: "nextUp" }),
    { ...stop("stay", 0), kind: "stay" as const },
    { ...stop("idea", 0), kind: "idea" as const },
  ];
  expect(order(markers)).toEqual(["stay", "next", "later", "done"]);
  const stacked = stackStops(markers, 0);
  expect(stacked.get("stay")).toMatchObject({ x: 0, y: 0 });
  // Their radiuses, 21 px with the halo and 18 px, and 2 px of air.
  expect(stacked.get("next")!.x).toBeCloseTo(41);
  // Picking one brings it to the top, where it stands.
  expect(order(markers, ["done"])[0]).toBe("done");
  expect(stackStops(markers, 0, ["done"]).get("done")!.x).toBe(stacked.get("done")!.x);
});
