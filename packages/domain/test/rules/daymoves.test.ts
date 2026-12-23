import { describe, expect, test } from "bun:test";
import { moveDays } from "../../src/rules/daymoves.ts";
import { reorderStops } from "../../src/rules/reorder.ts";
import { resizeStop } from "../../src/rules/resize.ts";
import { stop } from "./fixtures.ts";

// Seoul Apr 1–5, Busan Apr 5–7, Osaka Apr 7–10, home on Apr 12 (two free nights).
const stops = [
  stop("seoul", 0, "2027-04-01", "2027-04-05"),
  stop("busan", 1, "2027-04-05", "2027-04-07"),
  stop("osaka", 2, "2027-04-07", "2027-04-10"),
];
const resized = (stopId: string, nights: number, mode: "shift" | "shorten") => {
  const result = resizeStop({
    trip: { endDate: "2027-04-12" },
    stops,
    stays: [],
    legs: [],
    options: [],
    segments: [],
    stopId,
    nights,
    mode,
  });
  if (!result.ok) throw new Error(result.error);
  return new Map(result.stops.map((s) => [s.id, s]));
};
const dates = ["2027-04-02", "2027-04-04", "2027-04-05", "2027-04-06", "2027-04-08", "2027-04-10"];

describe("moveDays", () => {
  test("shift: the days of later Stops and the way Home move; the resized Stop's own days stay", () => {
    expect(moveDays(stops, resized("seoul", 6, "shift"), dates)).toEqual(
      new Map([
        ["2027-04-05", "2027-04-07"],
        ["2027-04-06", "2027-04-08"],
        ["2027-04-08", "2027-04-10"],
        ["2027-04-10", "2027-04-12"],
      ]),
    );
  });

  test("shorten: only the next Stop's arrival (its Travel Day) moves; its other days stay", () => {
    expect(moveDays(stops, resized("seoul", 3, "shorten"), dates)).toEqual(
      new Map([["2027-04-05", "2027-04-04"]]),
    );
    expect(moveDays(stops, resized("seoul", 5, "shorten"), dates)).toEqual(
      new Map([["2027-04-05", "2027-04-06"]]),
    );
  });

  test("reorder: each Stop's days move with it", () => {
    const result = reorderStops({ stops, stays: [], orderedIds: ["busan", "seoul", "osaka"] });
    if (!result.ok) throw new Error(result.error);
    expect(moveDays(stops, new Map(result.stops.map((s) => [s.id, s])), dates)).toEqual(
      new Map([
        ["2027-04-02", "2027-04-04"],
        ["2027-04-04", "2027-04-06"],
        ["2027-04-05", "2027-04-01"],
        ["2027-04-06", "2027-04-02"],
      ]),
    );
  });
});
