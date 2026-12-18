import { describe, expect, test } from "bun:test";
import { reorderStops } from "../../src/rules/reorder.ts";
import { resizeStop } from "../../src/rules/resize.ts";
import { leg, option, segment, stay, stop } from "./fixtures.ts";

// Seoul Apr 1–5 (4 nights), Busan Apr 5–7 (2), Osaka Apr 7–10 (3).
const stops = [
  stop("seoul", 0, "2027-04-01", "2027-04-05"),
  stop("busan", 1, "2027-04-05", "2027-04-07"),
  stop("osaka", 2, "2027-04-07", "2027-04-10"),
];
const base = {
  trip: { endDate: "2027-04-11" },
  stops,
  stays: [
    stay("seoul-hotel", "seoul", "2027-04-01", "2027-04-05", "booked"),
    stay("busan-hotel", "busan", "2027-04-05", "2027-04-07", "planned"),
    stay("osaka-hotel", "osaka", "2027-04-07", "2027-04-10", "booked"),
  ],
  legs: [leg("ktx", "seoul", "busan"), leg("ferry", "busan", "osaka")],
  options: [option("ktx", "planned"), option("ferry", "booked")],
  segments: [
    segment("ktx", "ktx-o", ["2027-04-05", "10:00"], ["2027-04-05", "12:40"]),
    segment("ferry", "ferry-o", ["2027-04-07", "15:00"], ["2027-04-07", "22:00"]),
  ],
};

describe("resizeStop", () => {
  test("shift: later Stops and the Trip end move; only unbooked things move with them", () => {
    const result = resizeStop({ ...base, stopId: "seoul", nights: 6, mode: "shift" });
    if (!result.ok) throw new Error(result.error);
    expect(result.tripEndDate).toBe("2027-04-13");
    expect(result.stops).toEqual([
      { id: "seoul", arriveDate: "2027-04-01", departDate: "2027-04-07" },
      { id: "busan", arriveDate: "2027-04-07", departDate: "2027-04-09" },
      { id: "osaka", arriveDate: "2027-04-09", departDate: "2027-04-12" },
    ]);
    // The planned Busan hotel moves; the booked Seoul and Osaka hotels don't.
    expect(result.stays).toEqual([
      { id: "busan-hotel", checkInDate: "2027-04-07", checkOutDate: "2027-04-09" },
    ]);
    // The planned KTX moves with Seoul's departure; the booked ferry stays.
    expect(result.segments).toEqual([{ id: "ktx", departDate: "2027-04-07", arriveDate: "2027-04-07" }]);
  });

  test("shorten: the next Stop absorbs the change and the Trip end stays", () => {
    const result = resizeStop({ ...base, stopId: "busan", nights: 1, mode: "shorten" });
    if (!result.ok) throw new Error(result.error);
    expect(result.tripEndDate).toBe("2027-04-11");
    expect(result.stops).toEqual([
      { id: "busan", arriveDate: "2027-04-05", departDate: "2027-04-06" },
      { id: "osaka", arriveDate: "2027-04-06", departDate: "2027-04-10" },
    ]);
    // The planned Busan hotel gives up its last night; the booked Osaka hotel keeps its dates.
    expect(result.stays).toEqual([
      { id: "busan-hotel", checkInDate: "2027-04-05", checkOutDate: "2027-04-06" },
    ]);
    // The ferry is booked, so it does not move.
    expect(result.segments).toEqual([]);
  });

  test("shorten refuses to leave the next Stop without a night", () => {
    const result = resizeStop({ ...base, stopId: "seoul", nights: 6, mode: "shorten" });
    expect(result).toEqual({ ok: false, error: "The next Stop would have no nights left" });
  });

  test("the last Stop has no next Stop, so shorten moves the Trip end like shift", () => {
    const result = resizeStop({ ...base, stopId: "osaka", nights: 2, mode: "shorten" });
    if (!result.ok) throw new Error(result.error);
    expect(result.tripEndDate).toBe("2027-04-10");
    expect(result.stops).toEqual([{ id: "osaka", arriveDate: "2027-04-07", departDate: "2027-04-09" }]);
  });

  test("a Stop keeps at least one night", () => {
    expect(resizeStop({ ...base, stopId: "busan", nights: 0, mode: "shift" }).ok).toBe(false);
  });
});

describe("reorderStops", () => {
  test("Stops keep their nights and are laid out back to back from the first arrival", () => {
    const result = reorderStops({ stops, stays: base.stays, orderedIds: ["busan", "seoul", "osaka"] });
    if (!result.ok) throw new Error(result.error);
    expect(result.stops).toEqual([
      { id: "busan", position: 0, arriveDate: "2027-04-01", departDate: "2027-04-03" },
      { id: "seoul", position: 1, arriveDate: "2027-04-03", departDate: "2027-04-07" },
    ]);
    // Osaka keeps its position and dates, so it isn't listed; the booked Seoul hotel doesn't move.
    expect(result.stays).toEqual([
      { id: "busan-hotel", checkInDate: "2027-04-01", checkOutDate: "2027-04-03" },
    ]);
  });

  test("the order must name every Stop exactly once", () => {
    expect(reorderStops({ stops, stays: [], orderedIds: ["busan", "seoul"] }).ok).toBe(false);
    expect(reorderStops({ stops, stays: [], orderedIds: ["busan", "busan", "osaka"] }).ok).toBe(false);
  });
});
