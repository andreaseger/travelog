import { describe, expect, test } from "vite-plus/test";
import type { Overview } from "../../data/trip.ts";
import { legFix, stayFix } from "./fixes.ts";

const stop = (id: string, number: number, arriveDate: string, departDate: string, stays: object[] = []) => ({
  id,
  number,
  destinationId: `${id}-d`,
  arriveDate,
  departDate,
  stays,
});

const overview = (stay: { checkInDate: string; checkOutDate: string }) =>
  ({
    trip: { startDate: "2027-04-10", endDate: "2027-04-26" },
    destinations: [
      { id: "osaka-d", name: "Osaka" },
      { id: "onomichi-d", name: "Onomichi" },
      { id: "kyoto-d", name: "Kyoto" },
    ],
    stops: [
      stop("osaka", 1, "2027-04-10", "2027-04-18"),
      stop("onomichi", 2, "2027-04-18", "2027-04-20"),
      stop("kyoto", 3, "2027-04-20", "2027-04-25", [{ id: "inn", ...stay }]),
    ],
    dayTrips: [],
    legs: [
      {
        id: "leg",
        fromStopId: "osaka",
        toStopId: "onomichi",
        selected: { segments: [{ departDate: "2027-04-17", arriveDate: "2027-04-17" }] },
      },
      { id: "out", fromStopId: null, toStopId: "osaka", selected: { segments: [] } },
    ],
  }) as unknown as Overview;

const fits = { checkInDate: "2027-04-20", checkOutDate: "2027-04-25" };

describe("a Stop that follows its Stay", () => {
  test("a Stay that fits needs nothing", () => {
    expect(stayFix(overview(fits), "inn")).toBeNull();
  });

  test("starting earlier takes the night from the Stop before, and says so", () => {
    const fix = stayFix(overview({ ...fits, checkInDate: "2027-04-19" }), "inn");
    expect(fix).toMatchObject({
      dates: [{ id: "kyoto", arriveDate: "2027-04-19" }],
      label: "Start the Stop on 19 April",
      effect: "Onomichi ends a night earlier",
      refused: null,
      done: "The Kyoto Stop now starts on 19 April, Onomichi ends a night earlier.",
    });
  });

  test("both ends at once", () => {
    const fix = stayFix(overview({ checkInDate: "2027-04-19", checkOutDate: "2027-04-26" }), "inn");
    expect(fix).toMatchObject({
      label: "Make the Stop 19–26 April",
      dates: [{ id: "kyoto", arriveDate: "2027-04-19", departDate: "2027-04-26" }],
    });
  });

  test("a Stay past the Trip, or one that swallows the Stop before, can't be followed", () => {
    expect(stayFix(overview({ ...fits, checkOutDate: "2027-04-28" }), "inn")?.refused).toBeTruthy();
    expect(stayFix(overview({ ...fits, checkInDate: "2027-04-17" }), "inn")?.refused).toBeTruthy();
  });
});

describe("the Stops around a Leg", () => {
  test("follow its Segments", () => {
    expect(legFix(overview(fits), "leg")).toMatchObject({
      dates: [
        { id: "osaka", departDate: "2027-04-17" },
        { id: "onomichi", arriveDate: "2027-04-17" },
      ],
      refused: null,
    });
  });

  test("a Leg without a Segment or from Home has no such fix", () => {
    expect(legFix(overview(fits), "out")).toBeNull();
  });
});
