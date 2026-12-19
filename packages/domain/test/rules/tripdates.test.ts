import { describe, expect, test } from "bun:test";
import { moveTrip, shiftDates } from "../../src/rules/tripdates.ts";
import { option, segment, stay, stop } from "./fixtures.ts";

// A Trip Apr 1–12: Seoul Apr 1–5, Busan Apr 5–10, two free nights before home.
const base = {
  trip: { startDate: "2027-04-01", endDate: "2027-04-12" },
  stops: [stop("seoul", 0, "2027-04-01", "2027-04-05"), stop("busan", 1, "2027-04-05", "2027-04-10")],
  stays: [
    stay("seoul-hotel", "seoul", "2027-04-01", "2027-04-05", "booked"),
    stay("busan-hotel", "busan", "2027-04-05", "2027-04-10", "planned"),
  ],
  options: [option("flight", "booked"), option("ktx", "planned")],
  segments: [
    segment("flight", "flight-o", ["2027-03-31", "19:25", "Europe/Vienna"], ["2027-04-01", "14:15"]),
    segment("ktx", "ktx-o", ["2027-04-05", "10:00"], ["2027-04-05", "12:40"]),
  ],
  destinationNames: new Map([
    ["d-seoul", "Seoul"],
    ["d-busan", "Busan"],
  ]),
};

describe("moveTrip", () => {
  test("moving the start a week later moves every Stop and the end a week later; booked things stay", () => {
    const result = moveTrip({ ...base, startDate: "2027-04-08" });
    if (!result.ok) throw new Error(result.error);
    expect(result).toMatchObject({ startDate: "2027-04-08", endDate: "2027-04-19", days: 7 });
    expect(result.stops).toEqual([
      { id: "seoul", arriveDate: "2027-04-08", departDate: "2027-04-12" },
      { id: "busan", arriveDate: "2027-04-12", departDate: "2027-04-17" },
    ]);
    expect(result.stays).toEqual([
      { id: "busan-hotel", checkInDate: "2027-04-12", checkOutDate: "2027-04-17" },
    ]);
    expect(result.segments).toEqual([{ id: "ktx", departDate: "2027-04-12", arriveDate: "2027-04-12" }]);
  });

  test("a new end given with the start is kept, as long as the moved Stops fit", () => {
    const shorter = moveTrip({ ...base, startDate: "2027-03-30", endDate: "2027-04-08" });
    if (!shorter.ok) throw new Error(shorter.error);
    expect(shorter.endDate).toBe("2027-04-08");
    expect(shorter.stops.at(-1)).toEqual({ id: "busan", arriveDate: "2027-04-03", departDate: "2027-04-08" });

    expect(moveTrip({ ...base, startDate: "2027-04-03", endDate: "2027-04-10" })).toEqual({
      ok: false,
      error:
        "Busan would end on 12 Apr, after the Trip ends on 10 Apr: pick a later end or shorten the Stops first",
    });
  });

  test("the Day Plans' dates move by the same number of days", () => {
    expect(shiftDates(["2027-04-02", "2027-04-02", "2027-04-11"], -2)).toEqual(
      new Map([
        ["2027-04-02", "2027-03-31"],
        ["2027-04-11", "2027-04-09"],
      ]),
    );
  });
});
