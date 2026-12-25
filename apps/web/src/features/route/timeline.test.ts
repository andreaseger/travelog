import { describe, expect, test } from "vite-plus/test";
import type { Overview } from "../../data/trip.ts";
import { formatDuration, formatMoney, parseMoney } from "./format.ts";
import {
  byModes,
  clockText,
  clockWords,
  legClock,
  legSummary,
  moreOptionsText,
  newStopDates,
  offRouteLegs,
  timelineRows,
} from "./timeline.ts";

const seg = (over: Partial<Parameters<typeof legSummary>[0][number]> = {}) => ({
  departDate: "2027-04-14",
  departTime: "10:00",
  departTz: "Asia/Seoul",
  arriveDate: "2027-04-14",
  arriveTime: "12:40",
  arriveTz: "Asia/Seoul",
  ...over,
});

test("a Leg by train, train and bus says each once, unless its title does", () => {
  const leg = { modes: ["train", "train", "bus"], modesTentative: false };
  expect(byModes("G1234", leg)).toBe(", by train and bus");
  expect(byModes("Train", leg)).toBe(", by train and bus");
  expect(byModes("Train + Bus", leg)).toBe("");
});

describe("legSummary", () => {
  test("an overnight flight across time zones: local times, +1 and the real duration", () => {
    const summary = legSummary([
      seg({
        departDate: "2027-04-01",
        departTime: "19:25",
        departTz: "Europe/Vienna",
        arriveDate: "2027-04-02",
        arriveTime: "14:15",
        arriveTz: "Asia/Seoul",
      }),
    ]);
    expect(summary?.times).toBe("19:25 → 14:15+1");
    // Vienna is UTC+2 in April, Seoul UTC+9: 19:25+2 → 14:15+9 is 11 h 50.
    expect(formatDuration(summary!.minutes)).toBe("11\u00a0h\u00a050");
    expect(clockText(summary!.clock)).toBe("clocks\u00a0+7\u00a0h");
  });

  test("several Segments run from the first departure to the last arrival", () => {
    const summary = legSummary([
      seg({ departTime: "10:30", arriveTime: "14:10" }),
      seg({
        departTime: "15:51",
        arriveTime: "18:20",
        departTz: "Asia/Tokyo",
        arriveTz: "Asia/Tokyo",
      }),
    ]);
    expect(summary).toMatchObject({ times: "10:30 → 18:20", minutes: 470, clock: 0 });
    expect(legSummary([])).toBeNull();
  });

  test("without times the clocks follow from the time zones of the Leg's ends", () => {
    const overview = {
      trip: { startDate: "2027-01-10", homeTimeZone: "Europe/Vienna" },
      stops: [
        { id: "ishigaki", destinationId: "ishigaki", departDate: "2027-01-20" },
        { id: "taipei", destinationId: "taipei", departDate: "2027-01-25" },
      ],
      destinations: [
        { id: "ishigaki", timeZone: "Asia/Tokyo" },
        { id: "taipei", timeZone: "Asia/Taipei" },
      ],
    } as unknown as Parameters<typeof legClock>[0];
    const leg = (fromStopId: string | null, toStopId: string | null) =>
      ({ fromStopId, toStopId, selected: null }) as Parameters<typeof legClock>[1];
    expect(clockWords(legClock(overview, leg(null, "ishigaki")))).toBe("Clocks go forward 8\u00a0h");
    expect(clockWords(legClock(overview, leg("ishigaki", "taipei")))).toBe("Clocks go back 1\u00a0h");
    expect(clockWords(legClock(overview, leg("taipei", "taipei")))).toBe(false);
  });

  test("counts the other options", () => {
    expect(moreOptionsText(3, true)).toBe("+2 options");
    expect(moreOptionsText(2, true)).toBe("+1 option");
    expect(moreOptionsText(1, true)).toBeNull();
    expect(moreOptionsText(2, false)).toBe("+2 options");
  });
});

describe("money", () => {
  test("uses each currency's own minor units", () => {
    expect(formatMoney(59_800, "KRW")).toBe("₩59,800");
    expect(formatMoney(91_200, "EUR")).toBe("€912");
    expect(formatMoney(4150, "EUR")).toBe("€41.50");
    expect(parseMoney("41.5", "EUR")).toBe(4150);
    expect(parseMoney("59,800", "KRW")).toBe(59_800);
    expect(parseMoney("abc", "EUR")).toBeNull();
  });
});

function overview(over: Partial<Overview> = {}): Overview {
  const stop = (id: string, number: number, arriveDate: string, departDate: string) => ({
    id,
    number,
    destinationId: `d-${id}`,
    arriveDate,
    departDate,
    nights: 0,
    stays: [
      {
        id: `stay-${id}`,
        name: "Hotel",
        bookingStatus: "booked",
        checkInDate: arriveDate,
        checkOutDate: departDate,
      },
    ],
  });
  return {
    trip: {
      id: "t",
      name: "T",
      startDate: "2027-04-01",
      endDate: "2027-04-12",
      homeName: "Vienna",
      homeTimeZone: "Europe/Vienna",
      dayStart: "09:00",
      currency: "EUR",
      notes: "",
    },
    role: "owner",
    destinations: [],
    stops: [stop("a", 1, "2027-04-02", "2027-04-05"), stop("b", 2, "2027-04-07", "2027-04-12")],
    legs: [
      {
        id: "home-a",
        fromStopId: null,
        toStopId: "a",
        optionCount: 1,
        selected: {
          id: "o",
          title: "Fly",
          bookingStatus: "booked",
          price: null,
          currency: null,
          segments: [
            {
              ...seg({ departDate: "2027-04-01", arriveDate: "2027-04-02" }),
              id: "sg",
              carrier: null,
              number: null,
              fromName: "VIE",
              fromCode: null,
              toName: "ICN",
              toCode: null,
              stopoverDestinationId: null,
            },
          ],
        },
      },
    ],
    days: [],
    todos: [
      { key: "no-leg:a:b", kind: "gap", title: "Add a Leg from A to B", link: { type: "stop", id: "a" } },
      {
        key: "stay-dates:stay-b",
        kind: "conflict",
        title: "Hotel is booked …",
        link: { type: "stay", id: "stay-b" },
      },
      { key: "leg-unbooked:home-a", kind: "gap", title: "Book", link: { type: "leg", id: "home-a" } },
    ],
    openManualTodos: 0,
    ...over,
  } as Overview;
}

describe("timelineRows", () => {
  test("Home at both ends, a Leg slot before each Stop and one back home", () => {
    const rows = timelineRows(overview());
    expect(
      rows.map((r) =>
        r.kind === "stop" ? r.stop.id : r.kind === "leg" ? `${r.fromStopId}>${r.toStopId}` : r.kind,
      ),
    ).toEqual(["home", "null>a", "a", "a>b", "b", "b>null", "home"]);
  });

  test("To-dos sit where they belong and gaps are counted in nights", () => {
    const rows = timelineRows(overview());
    const [, homeA, a, ab, b, bHome] = rows as any[];
    // The overnight flight covers the night between leaving home and arriving.
    expect(homeA.gapNights).toBe(0);
    expect(homeA.todos.map((t: any) => t.key)).toEqual(["leg-unbooked:home-a"]);
    expect(a.todos).toEqual([]);
    expect(ab).toMatchObject({ leg: undefined, gapNights: 2 });
    expect(ab.todos.map((t: any) => t.key)).toEqual(["no-leg:a:b"]);
    // A Stay's Conflict shows on its Stop.
    expect(b.todos.map((t: any) => t.key)).toEqual(["stay-dates:stay-b"]);
    expect(bHome.gapNights).toBe(0);
  });

  test("a Leg whose Stops are no longer next to each other is off the route", () => {
    const o = overview();
    expect(offRouteLegs(o)).toEqual([]);
    const swapped = { ...o, stops: [o.stops[1]!, o.stops[0]!] };
    expect(offRouteLegs(swapped).map((l) => l.id)).toEqual(["home-a"]);
  });
});

describe("newStopDates", () => {
  test("fills the gap after the Stop before it", () => {
    expect(newStopDates(overview(), 1)).toEqual({ arriveDate: "2027-04-05", departDate: "2027-04-07" });
  });

  test("never past the Trip end: with no free nights left, the last 2 nights before it", () => {
    // b ends on the Trip end, Apr 12.
    expect(newStopDates(overview(), 2)).toEqual({ arriveDate: "2027-04-10", departDate: "2027-04-12" });
    const o = overview();
    const oneFree = { ...o, stops: [o.stops[0]!, { ...o.stops[1]!, departDate: "2027-04-11" }] };
    // One free night left: that night.
    expect(newStopDates(oneFree, 2)).toEqual({ arriveDate: "2027-04-11", departDate: "2027-04-12" });
  });

  test("a Trip of a single night gets that night", () => {
    const o = overview();
    const short = { ...o, trip: { ...o.trip, startDate: "2027-04-01", endDate: "2027-04-02" }, stops: [] };
    expect(newStopDates(short, 0)).toEqual({ arriveDate: "2027-04-01", departDate: "2027-04-02" });
  });
});
