import { describe, expect, test } from "vite-plus/test";
import { changesDates, planTripDates } from "./tripDates.ts";

// 49 days: Sun 29 Nov 2026 to Sat 16 Jan 2027.
const trip = { startDate: "2026-11-29", endDate: "2027-01-16" };

describe("planTripDates", () => {
  test("a new start moves everything and the end by as many days, keeping the length", () => {
    expect(planTripDates(trip, { start: "2026-12-06", end: null }, true)).toEqual({
      ok: true,
      patch: { startDate: "2026-12-06", endDate: "2027-01-23", moveEverything: true },
      days: 7,
    });
  });

  test("an end picked with the new start is kept", () => {
    expect(planTripDates(trip, { start: "2026-11-22", end: "2027-01-20" }, true)).toEqual({
      ok: true,
      patch: { startDate: "2026-11-22", endDate: "2027-01-20", moveEverything: true },
      days: -7,
    });
  });

  test("without moving everything, the Stops and an end not picked stay", () => {
    expect(planTripDates(trip, { start: "2026-11-27", end: null }, false)).toEqual({
      ok: true,
      patch: { startDate: "2026-11-27", endDate: "2027-01-16" },
      days: 0,
    });
  });

  test("the same start never moves anything, whatever the option says", () => {
    const plan = planTripDates(trip, { start: "2026-11-29", end: "2027-01-20" }, true);
    expect(plan).toEqual({ ok: true, patch: { startDate: "2026-11-29", endDate: "2027-01-20" }, days: 0 });
    expect(changesDates(trip, plan)).toBe(true);
    expect(changesDates(trip, planTripDates(trip, { start: "2026-11-29", end: null }, true))).toBe(false);
  });

  test("asks for the missing day", () => {
    expect(planTripDates(trip, { start: null, end: null }, true).ok).toBe(false);
    // Past the old end with the Stops staying: the end has to be picked.
    expect(planTripDates(trip, { start: "2027-01-20", end: null }, false)).toEqual({
      ok: false,
      error: "Pick the day you're back home on the calendar.",
    });
  });
});
