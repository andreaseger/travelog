import { describe, expect, test } from "vite-plus/test";
import { fitDays, fitNames, stopNights } from "./nights.ts";

const stay = (bookingStatus: string, checkInDate: string, checkOutDate: string) =>
  ({
    id: bookingStatus,
    name: "Inn",
    bookingStatus,
    checkInDate,
    checkOutDate,
    lat: null,
    lng: null,
  }) as Parameters<typeof stopNights>[0]["stays"][number];

describe("stopNights", () => {
  test("a night takes the most certain Stay that covers it; the last day is no night", () => {
    const stop = {
      arriveDate: "2026-04-28",
      departDate: "2026-05-03",
      stays: [
        stay("planned", "2026-04-28", "2026-04-30"),
        stay("booked", "2026-04-29", "2026-04-30"),
        stay("noBooking", "2026-04-30", "2026-05-01"),
        stay("cancelled", "2026-05-01", "2026-05-03"),
      ],
    };
    expect(stopNights(stop, "2026-04-29")).toEqual([
      { date: "2026-04-28", bed: "planned", when: "past" },
      { date: "2026-04-29", bed: "booked", when: "tonight" },
      { date: "2026-04-30", bed: "booked", when: undefined },
      { date: "2026-05-01", bed: "none", when: undefined },
      { date: "2026-05-02", bed: "none", when: undefined },
    ]);
  });
});

describe("fitNames", () => {
  const stops = [
    { nights: 3, named: 70, bare: 40 },
    { nights: 10, named: 60, bare: 40 },
    { nights: 2, named: 90, bare: 40, first: true },
  ];
  const named = (width: number) => fitNames(stops, width).map((f) => f.named);

  test("all names show where there is room", () => expect(named(400)).toEqual([true, true, true]));
  test("where you are and the longest Stops keep theirs first", () => {
    // 40 + 78 + 40 for the least, 16 between them, 50 more for the Stop you are in.
    expect(named(224)).toEqual([false, true, true]);
    expect(named(254)).toEqual([true, true, true]);
  });
  test("blocks stay 6 px wide however little room there is", () => {
    expect(fitNames(stops, 100).map((f) => f.min)).toEqual([40, 78, 90]);
  });
});

describe("fitDays", () => {
  const neighbours = [
    { named: 80, bare: 30 },
    { named: 80, bare: 30 },
  ];
  const fit = (width: number, days: number) => fitDays({ width, days, all: 64, neighbours });

  test("days share the room beside the named Stops", () => {
    // 176 for the neighbours, 72 for the Stop itself, 32 between the days.
    expect(fit(780, 5)).toEqual({ named: true, dayWidth: 100 });
  });
  test("the names of the Stops beside go before the words of a day", () => {
    expect(fit(780, 9)).toEqual({ named: false, dayWidth: (780 - 76 - 72 - 64) / 9 });
  });
  test("a day never gets narrower than 40 px", () => {
    expect(fit(400, 12)).toEqual({ named: false, dayWidth: 40 });
  });
});
