import { describe, expect, test } from "bun:test";
import { generateTodos, resolveDueDate } from "../../src/rules/todos.ts";
import { leg, option, segment, stay, stop } from "./fixtures.ts";

const trip = { startDate: "2027-04-01", endDate: "2027-04-10", homeName: "Vienna" };
const destinationNames = new Map([
  ["d-seoul", "Seoul"],
  ["d-busan", "Busan"],
  ["d-osaka", "Osaka"],
]);
const stops = [
  stop("seoul", 0, "2027-04-01", "2027-04-05"),
  stop("busan", 1, "2027-04-05", "2027-04-07"),
  stop("osaka", 2, "2027-04-08", "2027-04-10"),
];

/** A fully planned route: every Stop has a Stay, every Leg is booked. */
function complete() {
  return {
    trip,
    stops,
    destinationNames,
    stays: [
      stay("s1", "seoul", "2027-04-01", "2027-04-05", "booked"),
      stay("s2", "busan", "2027-04-05", "2027-04-07", "booked"),
      stay("s3", "osaka", "2027-04-08", "2027-04-10", "booked"),
    ],
    legs: [
      leg("in", null, "seoul"),
      leg("ktx", "seoul", "busan"),
      leg("ferry", "busan", "osaka"),
      leg("out", "osaka", null),
    ],
    options: [
      option("in", "booked"),
      option("ktx", "booked"),
      option("ferry", "booked"),
      option("out", "booked"),
    ],
    segments: [
      segment("vie-icn", "in-o", ["2027-04-01", "08:00", "Europe/Vienna"], ["2027-04-01", "23:30"]),
      segment("ktx", "ktx-o", ["2027-04-05", "10:00"], ["2027-04-05", "12:40"]),
      // Overnight ferry: the night of Apr 7 is spent on board.
      segment("ferry", "ferry-o", ["2027-04-07", "15:00"], ["2027-04-08", "10:00", "Asia/Tokyo"]),
      segment(
        "kix-vie",
        "out-o",
        ["2027-04-10", "11:00", "Asia/Tokyo"],
        ["2027-04-10", "17:00", "Europe/Vienna"],
      ),
    ],
  };
}

const keys = (input: Parameters<typeof generateTodos>[0]) => generateTodos(input).map((t) => t.key);

describe("generateTodos", () => {
  test("a fully planned and booked route has nothing to do, and a night on board needs no bed", () => {
    expect(generateTodos(complete())).toEqual([]);
  });

  test("a Stop without a Stay, and Stays that leave nights uncovered", () => {
    const input = complete();
    input.stays = [stay("s1", "seoul", "2027-04-01", "2027-04-03", "booked"), input.stays[2]!];
    const todos = generateTodos(input);
    expect(todos.map((t) => t.key)).toEqual(["stay-gap:seoul", "stop-no-stay:busan"]);
    expect(todos[0]!.title).toBe("No Stay for 2 nights in Seoul (2027-04-03, 2027-04-04)");
    expect(todos[1]).toMatchObject({
      kind: "gap",
      title: "Find a Stay in Busan",
      link: { type: "stop", id: "busan" },
    });
  });

  test("a cancelled Stay counts as no Stay", () => {
    const input = complete();
    input.stays[1] = stay("s2", "busan", "2027-04-05", "2027-04-07", "cancelled");
    expect(keys(input)).toEqual(["stop-no-stay:busan"]);
  });

  test("missing Legs between consecutive Stops and to and from Home", () => {
    const input = complete();
    input.legs = [input.legs[1]!, input.legs[2]!];
    const todos = generateTodos(input);
    expect(todos.map((t) => t.title)).toEqual([
      "Add a Leg from Vienna to Seoul",
      "Add a Leg from Osaka to Vienna",
    ]);
    expect(todos.map((t) => t.key)).toEqual(["no-leg:home:seoul", "no-leg:osaka:home"]);
  });

  test("a Leg with no selected Leg Option, or a selected one not booked", () => {
    const input = complete();
    input.legs[1] = leg("ktx", "seoul", "busan", null);
    input.options[2] = option("ferry", "planned");
    expect(keys(input)).toEqual(["leg-unselected:ktx", "leg-unbooked:ferry"]);
  });

  test("a booked Stay with nights outside its Stop is a Conflict", () => {
    const input = complete();
    input.stops = [stop("seoul", 0, "2027-04-01", "2027-04-04"), ...stops.slice(1)];
    const todos = generateTodos(input);
    expect(todos.find((t) => t.key === "stay-dates:s1")).toMatchObject({
      kind: "conflict",
      link: { type: "stay", id: "s1" },
    });
  });

  test("a booked Leg departing on a date other than its Stop's departure is a Conflict", () => {
    const input = complete();
    input.stops = [
      stop("seoul", 0, "2027-04-01", "2027-04-06"),
      stop("busan", 1, "2027-04-06", "2027-04-07"),
      stops[2]!,
    ];
    expect(keys(input)).toContain("leg-date:ktx");
    // The same date change on a Leg not yet booked is no Conflict.
    input.options[1] = option("ktx", "planned");
    expect(keys(input)).not.toContain("leg-date:ktx");
  });

  test("a Segment arriving after the next one departs is a Conflict, comparing across time zones", () => {
    const input = complete();
    // Lands at KIX 10:00 Tokyo time; the train leaves 09:30 Seoul time, which is also 09:30 in Tokyo.
    input.segments.push(
      segment(
        "haruka",
        "ferry-o",
        ["2027-04-08", "09:30", "Asia/Seoul"],
        ["2027-04-08", "11:00", "Asia/Tokyo"],
        1,
      ),
    );
    expect(keys(input)).toEqual(["segment-overlap:haruka"]);
    // Vienna (UTC+2 in April) 03:30 is 10:30 in Tokyo, after the ferry arrives.
    input.segments[4] = segment(
      "haruka",
      "ferry-o",
      ["2027-04-08", "03:30", "Europe/Vienna"],
      ["2027-04-08", "11:00", "Asia/Tokyo"],
      1,
    );
    expect(keys(input)).toEqual([]);
  });
});

describe("generateTodos: nights and Stops", () => {
  test("every night of the Trip needs a Stop, unless it is spent on board", () => {
    const input = complete();
    // Seoul ends two nights early, and the Trip comes back a day after Osaka. Apr 7 is still
    // spent on the ferry.
    input.stops = [stop("seoul", 0, "2027-04-01", "2027-04-03"), ...stops.slice(1)];
    input.trip = { ...trip, endDate: "2027-04-11" };
    const gaps = generateTodos(input).filter((t) => t.key.startsWith("night-gap:"));
    expect(gaps).toEqual([
      {
        key: "night-gap:2027-04-03",
        kind: "gap",
        title: "No Stop for 2 nights between Seoul and Busan (2027-04-03, 2027-04-04)",
        link: { type: "stop", id: "busan" },
      },
      {
        key: "night-gap:2027-04-10",
        kind: "gap",
        title: "No Stop for 1 night between Osaka and Vienna (2027-04-10)",
        link: { type: "stop", id: "osaka" },
      },
    ]);
  });

  test("Stops that overlap", () => {
    const input = complete();
    input.stops = [stops[0]!, stop("busan", 1, "2027-04-04", "2027-04-07"), stops[2]!];
    expect(generateTodos(input).find((t) => t.key === "stop-overlap:seoul:busan")).toEqual({
      key: "stop-overlap:seoul:busan",
      kind: "gap",
      title: "The Stops in Seoul (2027-04-01 to 2027-04-05) and Busan (2027-04-04 to 2027-04-07) overlap",
      link: { type: "stop", id: "busan" },
    });
  });

  test("a Stay not booked that is left outside its Stop is a Conflict too", () => {
    const input = complete();
    // A resize couldn't move it without leaving it no night, so it kept its dates.
    input.stays[1] = stay("s2", "busan", "2027-04-04", "2027-04-05", "planned");
    expect(generateTodos(input).find((t) => t.key === "stay-dates:s2")).toMatchObject({
      kind: "conflict",
      title:
        "Hotel s2 is planned 2027-04-04 to 2027-04-05, but the Stop in Busan is 2027-04-05 to 2027-04-07",
    });
  });
});

describe("generateTodos: Legs off the route", () => {
  test("a Leg whose Stops are no longer next to each other is a To-do, or a Conflict when booked", () => {
    const input = complete();
    input.legs.push(leg("stale", "seoul", "osaka"), leg("old", "busan", "seoul"));
    input.options.push(option("stale", "planned"), option("old", "booked"));
    const todos = generateTodos(input);
    expect(todos.map((t) => [t.key, t.kind])).toEqual([
      ["leg-off-route:stale", "gap"],
      ["leg-off-route:old", "conflict"],
    ]);
    expect(todos[1]!.title).toBe(
      "Busan → Seoul is booked, but these Stops are no longer next to each other on the route",
    );
  });

  test("an off-route Leg's overnight Segment covers no night", () => {
    const input = complete();
    input.stops = [stops[0]!, stops[1]!, stop("osaka", 2, "2027-04-08", "2027-04-10")];
    input.legs[2] = leg("ferry", "seoul", "osaka");
    input.options[2] = option("ferry", "booked");
    expect(generateTodos(input).map((t) => t.key)).toContain("night-gap:2027-04-07");
  });
});

describe("generateTodos: Day Plan entries", () => {
  const entry = (id: string, date: string, destinationId: string | null, baseDestinationId = null) => ({
    id,
    date,
    name: id,
    destinationId,
    baseDestinationId,
  });

  test("an entry outside the Trip, or a Visit on a day the route isn't at its Destination, is a Conflict", () => {
    const input = complete();
    input.segments[2] = { ...input.segments[2]!, stopoverDestinationId: "d-fukuoka" };
    const todos = generateTodos({
      ...input,
      entries: [
        entry("Gyeongbokgung", "2027-04-03", "d-seoul"),
        // A Day Trip from Osaka, and a Stopover on the ferry's arrival day.
        { ...entry("Nara Park", "2027-04-09", "d-nara"), baseDestinationId: "d-osaka" },
        entry("Hakata ramen", "2027-04-08", "d-fukuoka"),
        entry("Jagalchi Market", "2027-04-09", "d-busan"),
        entry("Packing note", "2027-04-12", null),
      ],
    });
    expect(todos).toEqual([
      {
        key: "entry-date:Jagalchi Market",
        kind: "conflict",
        title: "Jagalchi Market is planned on 2027-04-09, but the route isn't in Busan that day",
        link: { type: "entry", id: "Jagalchi Market" },
      },
      {
        key: "entry-date:Packing note",
        kind: "conflict",
        title: "Packing note is planned on 2027-04-12, outside the Trip (2027-04-01 to 2027-04-10)",
        link: { type: "entry", id: "Packing note" },
      },
    ]);
  });
});

describe("resolveDueDate", () => {
  const trip = { startDate: "2027-04-01" };
  test("a fixed date stays fixed", () => {
    expect(resolveDueDate({ dueDate: "2027-02-01", dueRelative: null }, trip)).toBe("2027-02-01");
  });
  test("counts back from the Trip start or from a Day, across months", () => {
    expect(resolveDueDate({ dueDate: null, dueRelative: { days: 14, before: "trip_start" } }, trip)).toBe(
      "2027-03-18",
    );
    // Day 34 is May 4; 60 days before is March 5.
    expect(resolveDueDate({ dueDate: null, dueRelative: { days: 60, before: "day", day: 34 } }, trip)).toBe(
      "2027-03-05",
    );
  });
});
