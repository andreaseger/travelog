import { describe, expect, test } from "bun:test";
import { deriveDays } from "../../src/rules/days.ts";
import { leg, segment, stop } from "./fixtures.ts";

describe("deriveDays", () => {
  // Leave Home on Apr 1 (overnight flight), Seoul Apr 2–5, Busan Apr 5–7, fly Home Apr 7, back Apr 8.
  const stops = [stop("busan", 1, "2027-04-05", "2027-04-07"), stop("seoul", 0, "2027-04-02", "2027-04-05")];
  const legs = [
    leg("in", null, "seoul"),
    leg("ktx", "seoul", "busan"),
    leg("out", "busan", null),
    leg("undecided", "seoul", "busan", null),
  ];
  const segments = [
    segment("vie-icn", "in-o", ["2027-04-01", "19:25", "Europe/Vienna"], ["2027-04-02", "14:15"]),
    segment("ktx", "ktx-o", ["2027-04-05", "10:00"], ["2027-04-05", "12:40"]),
    segment("ktx-alt", "ktx-other", ["2027-04-04", "10:00"], ["2027-04-04", "12:40"]),
    segment("pus-vie", "out-o", ["2027-04-07", "23:50"], ["2027-04-08", "06:00", "Europe/Vienna"]),
  ];
  const days = deriveDays({ startDate: "2027-04-01", endDate: "2027-04-08", stops, legs, segments });

  test("numbers every date of the Trip from Day 1", () => {
    expect(days.map((d) => `${d.dayNumber}:${d.date}`)).toEqual([
      "1:2027-04-01",
      "2:2027-04-02",
      "3:2027-04-03",
      "4:2027-04-04",
      "5:2027-04-05",
      "6:2027-04-06",
      "7:2027-04-07",
      "8:2027-04-08",
    ]);
  });

  test("a departure date belongs to both Stops, in route order", () => {
    expect(days[4]!.stopIds).toEqual(["seoul", "busan"]);
    expect(days[3]!.stopIds).toEqual(["seoul"]);
  });

  test("dates outside every Stop are Home days", () => {
    expect(days.filter((d) => d.isHome).map((d) => d.date)).toEqual(["2027-04-01", "2027-04-08"]);
  });

  test("only Segments of the selected Leg Option make a Travel Day, departing or arriving", () => {
    expect(days.filter((d) => d.isTravelDay).map((d) => d.date)).toEqual([
      "2027-04-01",
      "2027-04-02",
      "2027-04-05",
      "2027-04-07",
      "2027-04-08",
    ]);
    // Landing on Apr 2 after the overnight flight from Vienna.
    expect(days[1]!.travelLegIds).toEqual(["in"]);
    expect(days[4]!.travelLegIds).toEqual(["ktx"]);
  });

  test("a Leg whose Stops are no longer next to each other makes no Travel Day", () => {
    const stale = deriveDays({
      startDate: "2027-04-01",
      endDate: "2027-04-08",
      stops,
      legs: [...legs, leg("back", "busan", "seoul")],
      segments: [...segments, segment("back", "back-o", ["2027-04-03", "09:00"], ["2027-04-03", "11:40"])],
    });
    expect(stale[2]!.isTravelDay).toBe(false);
  });
});
