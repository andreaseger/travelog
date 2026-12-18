import { describe, expect, test } from "vite-plus/test";
import { offlineDates } from "./prefetch.ts";

const trip = Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

describe("offlineDates", () => {
  test("today ± 2 days and the rest of the current Stop", () => {
    expect(offlineDates(trip, "2026-12-10", { arriveDate: "2026-12-08", departDate: "2026-12-15" })).toEqual([
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
    ]);
  });

  test("a Stop ending tomorrow still keeps two days ahead", () => {
    expect(offlineDates(trip, "2026-12-10", { arriveDate: "2026-12-09", departDate: "2026-12-11" })).toEqual([
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
  });

  test("before the Trip, its first days; after it, its last", () => {
    expect(offlineDates(trip, "2026-11-01", undefined)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(offlineDates(trip, "2027-01-05", undefined)).toEqual(["2026-12-18", "2026-12-19", "2026-12-20"]);
  });

  test("across a month end", () => {
    const dates = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"];
    expect(offlineDates(dates, "2026-12-01", undefined)).toEqual(dates);
  });
});
