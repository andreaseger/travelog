import { describe, expect, test } from "bun:test";
import { reorderStops } from "../../src/rules/reorder.ts";
import { resizeStop, setStopDates } from "../../src/rules/resize.ts";
import { generateTodos } from "../../src/rules/todos.ts";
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

const names = new Map([
  ["d-seoul", "Seoul"],
  ["d-busan", "Busan"],
  ["d-osaka", "Osaka"],
]);

describe("resizeStop", () => {
  test("shift: later Stops move into the free nights before the Trip end; only unbooked things move with them", () => {
    const result = resizeStop({
      ...base,
      trip: { endDate: "2027-04-12" },
      stopId: "seoul",
      nights: 6,
      mode: "shift",
    });
    if (!result.ok) throw new Error(result.error);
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

  test("shift: a Stop pushed past the Trip end is refused, naming it", () => {
    // One free night before the end (Apr 10–11), two nights more in Seoul.
    const result = resizeStop({
      ...base,
      destinationNames: names,
      stopId: "seoul",
      nights: 6,
      mode: "shift",
    });
    expect(result).toEqual({
      ok: false,
      error:
        "Osaka would end on 12 Apr, after the Trip ends on 11 Apr: shorten a later Stop or move the Trip end",
    });
  });

  test("shift: a shorter Stop pulls the later ones earlier and leaves nights without a Stop at the end", () => {
    const result = resizeStop({ ...base, stopId: "seoul", nights: 3, mode: "shift" });
    if (!result.ok) throw new Error(result.error);
    expect(result.stops.at(-1)).toEqual({ id: "osaka", arriveDate: "2027-04-06", departDate: "2027-04-09" });
    const moved = stops.map((s) => ({ ...s, ...result.stops.find((m) => m.id === s.id) }));
    const gaps = generateTodos({
      trip: { ...base.trip, startDate: "2027-04-01", homeName: "Vienna" },
      stops: moved,
      destinationNames: names,
      stays: [],
      legs: [],
      options: [],
      segments: [],
    }).filter((t) => t.key.startsWith("night-gap:"));
    expect(gaps.map((t) => t.title)).toEqual(["No Stop for 2 nights between Osaka and Vienna (9–10 April)"]);
  });

  test("shorten: the next Stop absorbs the change", () => {
    const result = resizeStop({ ...base, stopId: "busan", nights: 1, mode: "shorten" });
    if (!result.ok) throw new Error(result.error);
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

  test("the last Stop has no next Stop: it grows into the free nights, never past the Trip end", () => {
    const longer = resizeStop({ ...base, stopId: "osaka", nights: 4, mode: "shorten" });
    if (!longer.ok) throw new Error(longer.error);
    expect(longer.stops).toEqual([{ id: "osaka", arriveDate: "2027-04-07", departDate: "2027-04-11" }]);
    expect(
      resizeStop({ ...base, destinationNames: names, stopId: "osaka", nights: 5, mode: "shift" }),
    ).toEqual({
      ok: false,
      error: "Osaka would end on 12 Apr, after the Trip ends on 11 Apr: move the Trip end first",
    });
    const shorter = resizeStop({ ...base, stopId: "osaka", nights: 2, mode: "shorten" });
    if (!shorter.ok) throw new Error(shorter.error);
    expect(shorter.stops).toEqual([{ id: "osaka", arriveDate: "2027-04-07", departDate: "2027-04-09" }]);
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

describe("setStopDates", () => {
  const trip = { startDate: "2027-04-01", endDate: "2027-04-11" };
  const set = (dates: { id: string; arriveDate?: string; departDate?: string }[]) =>
    setStopDates({ ...base, trip, destinationNames: names, dates });

  test("an earlier start takes the night from the Stop before, with what isn't booked", () => {
    const result = set([{ id: "osaka", arriveDate: "2027-04-06" }]);
    if (!result.ok) throw new Error(result.error);
    expect(result.stops).toEqual([
      { id: "busan", arriveDate: "2027-04-05", departDate: "2027-04-06" },
      { id: "osaka", arriveDate: "2027-04-06", departDate: "2027-04-10" },
    ]);
    // The planned Busan hotel ends earlier; the booked ferry and the booked hotels stay.
    expect(result.stays).toEqual([
      { id: "busan-hotel", checkInDate: "2027-04-05", checkOutDate: "2027-04-06" },
    ]);
    expect(result.segments).toEqual([]);
  });

  test("a later start leaves the neighbour alone, and one given its own date moves too", () => {
    const later = set([{ id: "osaka", arriveDate: "2027-04-08" }]);
    expect(later.ok && later.stops.map((s) => s.id)).toEqual(["osaka"]);
    const both = set([
      { id: "seoul", departDate: "2027-04-04" },
      { id: "busan", arriveDate: "2027-04-04" },
    ]);
    if (!both.ok) throw new Error(both.error);
    expect(both.stops.map((s) => [s.arriveDate, s.departDate])).toEqual([
      ["2027-04-01", "2027-04-04"],
      ["2027-04-04", "2027-04-07"],
    ]);
    expect(both.segments).toEqual([{ id: "ktx", departDate: "2027-04-04", arriveDate: "2027-04-04" }]);
  });

  test("refused when a neighbour would lose its last night or the Trip is too short", () => {
    expect(set([{ id: "osaka", arriveDate: "2027-04-05" }])).toEqual({
      ok: false,
      error: "Busan would have no nights left",
    });
    expect(set([{ id: "osaka", departDate: "2027-04-12" }])).toMatchObject({ ok: false });
  });
});
