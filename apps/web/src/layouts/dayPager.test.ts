import { describe, expect, test } from "vite-plus/test";
import { dateRange, pagerDays } from "./dayPager.ts";

// A 29-day trip: Thu 2 Apr to Thu 30 Apr 2026.
const days = dateRange("2026-04-02", "2026-04-30");
const labels = (list: ReturnType<typeof pagerDays>) => list.map((d) => `${d.label} ${d.dayOfMonth}`);

describe("pagerDays", () => {
  test("during the trip: Today, Tomorrow and the weekday after", () => {
    const list = pagerDays({ days, today: "2026-04-21" });
    expect(labels(list)).toEqual(["Today 21", "Tomorrow 22", "Thu 23"]);
    expect(list[0]!.name).toBe("Day 20 · Tue 21 Apr");
  });

  test("a wider pager offers more days", () => {
    expect(labels(pagerDays({ days, today: "2026-04-21", count: 4 }))).toEqual([
      "Today 21",
      "Tomorrow 22",
      "Thu 23",
      "Fri 24",
    ]);
  });

  test("near the end it offers only the days that are left", () => {
    expect(labels(pagerDays({ days, today: "2026-04-30" }))).toEqual(["Today 30"]);
  });

  test("before the trip it offers the first days, by weekday", () => {
    expect(labels(pagerDays({ days, today: "2026-03-20" }))).toEqual(["Thu 2", "Fri 3", "Sat 4"]);
  });

  test("the day before the trip calls its first day Tomorrow", () => {
    expect(labels(pagerDays({ days, today: "2026-04-01" }))[0]).toBe("Tomorrow 2");
  });

  test("after the trip it offers the last days", () => {
    expect(labels(pagerDays({ days, today: "2026-05-10" }))).toEqual(["Tue 28", "Wed 29", "Thu 30"]);
  });

  test("a day picked from all days takes the last slot, in date order", () => {
    expect(labels(pagerDays({ days, today: "2026-04-21", selected: "2026-04-27" }))).toEqual([
      "Today 21",
      "Tomorrow 22",
      "Mon 27",
    ]);
    expect(labels(pagerDays({ days, today: "2026-04-21", selected: "2026-04-05" }))).toEqual([
      "Sun 5",
      "Today 21",
      "Tomorrow 22",
    ]);
  });

  test("a selected day in the window or outside the trip changes nothing", () => {
    const plain = labels(pagerDays({ days, today: "2026-04-21" }));
    expect(labels(pagerDays({ days, today: "2026-04-21", selected: "2026-04-22" }))).toEqual(plain);
    expect(labels(pagerDays({ days, today: "2026-04-21", selected: "2026-06-01" }))).toEqual(plain);
  });

  test("crosses month ends", () => {
    const may = dateRange("2026-04-28", "2026-05-03");
    expect(labels(pagerDays({ days: may, today: "2026-04-30" }))).toEqual([
      "Today 30",
      "Tomorrow 1",
      "Sat 2",
    ]);
  });
});
