import { describe, expect, test } from "vite-plus/test";
import {
  addMonths,
  monthWeeks,
  pickDate,
  previewEnd,
  rangeSummary,
  shiftMonths,
  type DateRange,
} from "./dateRange.ts";

const empty: DateRange = { start: null, end: null };
const started: DateRange = { start: "2027-08-28", end: null };

describe("pickDate", () => {
  test("the first pick sets the start and the second the end", () => {
    const first = pickDate(empty, "2027-08-28", "nights");
    expect(first).toEqual(started);
    expect(pickDate(first, "2027-08-31", "nights")).toEqual({ start: "2027-08-28", end: "2027-08-31" });
  });

  test("a pick before the start starts again from that day", () => {
    expect(pickDate(started, "2027-08-20", "nights")).toEqual({ start: "2027-08-20", end: null });
  });

  test("a pick after a finished range starts a new one", () => {
    const done = { start: "2027-08-28", end: "2027-08-31" };
    expect(pickDate(done, "2027-09-02", "nights")).toEqual({ start: "2027-09-02", end: null });
  });

  test("nights need the end after the start; days may end on the start day", () => {
    expect(pickDate(started, "2027-08-28", "nights")).toBe(started);
    expect(pickDate(started, "2027-08-29", "nights")).toEqual({ start: "2027-08-28", end: "2027-08-29" });
    expect(pickDate(started, "2027-08-28", "days")).toEqual({ start: "2027-08-28", end: "2027-08-28" });
  });
});

describe("previewEnd", () => {
  test("previews a day that would finish the range", () => {
    expect(previewEnd(started, "2027-09-03", "nights")).toBe("2027-09-03");
    expect(previewEnd(started, "2027-08-28", "days")).toBe("2027-08-28");
  });

  test("previews nothing before the start, on the arrival day for nights, or once the range is done", () => {
    expect(previewEnd(started, "2027-08-27", "nights")).toBeNull();
    expect(previewEnd(started, "2027-08-28", "nights")).toBeNull();
    expect(previewEnd({ start: "2027-08-28", end: "2027-08-31" }, "2027-09-03", "nights")).toBeNull();
  });
});

describe("rangeSummary", () => {
  const prompts = { start: "Pick the day you arrive", end: "pick the day you leave" };

  test("counts nights for a Stay or Stop and days, both ends included, for a Trip", () => {
    const range = { start: "2027-08-28", end: "2027-08-31" };
    expect(rangeSummary(range, "nights", prompts)).toBe("Sat 28 Aug → Tue 31 Aug · 3\u00a0nights");
    expect(rangeSummary(range, "days", prompts)).toBe("Sat 28 Aug → Tue 31 Aug · 4\u00a0days");
    expect(rangeSummary({ start: "2027-08-28", end: "2027-08-28" }, "days", prompts)).toBe(
      "Sat 28 Aug → Sat 28 Aug · 1\u00a0day",
    );
  });

  test("says what to pick next", () => {
    expect(rangeSummary(empty, "nights", prompts)).toBe("Pick the day you arrive");
    expect(rangeSummary(started, "nights", prompts)).toBe("Sat 28 Aug → pick the day you leave");
  });

  test("counts across a daylight-saving change and a year end", () => {
    expect(rangeSummary({ start: "2027-03-27", end: "2027-03-29" }, "nights", prompts)).toMatch(
      /2\u00a0nights$/,
    );
    expect(rangeSummary({ start: "2027-12-30", end: "2028-01-02" }, "nights", prompts)).toMatch(
      /3\u00a0nights$/,
    );
  });
});

describe("months", () => {
  test("steps months across a year and keeps the day inside the month", () => {
    expect(addMonths("2027-12-15", 1)).toBe("2028-01-01");
    expect(addMonths("2027-01-31", -1)).toBe("2026-12-01");
    expect(shiftMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(shiftMonths("2028-03-31", -1)).toBe("2028-02-29");
  });

  test("lays a month out in weeks from the locale's first weekday", () => {
    // August 2027 starts on a Sunday.
    const monday = monthWeeks("2027-08-01", 1);
    expect(monday[0]).toEqual([null, null, null, null, null, null, "2027-08-01"]);
    expect(monday.at(-1)).toEqual(["2027-08-30", "2027-08-31", null, null, null, null, null]);
    const sunday = monthWeeks("2027-08-01", 0);
    expect(sunday[0]![0]).toBe("2027-08-01");
    expect(sunday.flat().filter(Boolean)).toHaveLength(31);
  });
});
