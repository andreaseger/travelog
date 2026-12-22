import { describe, expect, test } from "bun:test";
import type { RouteEntry } from "../../src/rules/route.ts";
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
    expect(todos[0]!.title).toBe("No Stay for 2 nights in Seoul (3–4 April)");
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

  test("the To-do to book a Leg names what to book, from its Segments or else the Leg Option", () => {
    const input = complete();
    input.options[1] = { ...option("ktx", "planned"), mode: "train" };
    input.options[2] = option("ferry", "planned");
    input.segments[2] = { ...input.segments[2]!, mode: "ferry" };
    expect(generateTodos(input).map((t) => t.title)).toEqual([
      "Book the train Seoul → Busan",
      "Book the ferry Busan → Osaka",
    ]);
  });

  test("a Leg that needs no booking is settled, also when its times no longer match the route", () => {
    const input = complete();
    input.options[1] = option("ktx", "noBooking");
    input.segments[1] = segment("ktx", "ktx-o", ["2027-04-04", "10:00"], ["2027-04-04", "12:40"]);
    expect(generateTodos(input)).toEqual([]);
  });

  test("a booked Stay with nights outside its Stop is a Conflict", () => {
    const input = complete();
    input.stops = [stop("seoul", 0, "2027-04-01", "2027-04-04"), ...stops.slice(1)];
    const todos = generateTodos(input);
    expect(todos.find((t) => t.key === "stay-dates:s1")).toMatchObject({
      kind: "conflict",
      title: "Hotel s1 is booked until 5 April, but the Stop in Seoul ends on 4 April",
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
        title: "No Stop for 2 nights between Seoul and Busan (3–4 April)",
        link: { type: "stop", id: "busan" },
      },
      {
        key: "night-gap:2027-04-10",
        kind: "gap",
        title: "No Stop for 1 night between Osaka and Vienna (10 April)",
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
      title: "The Stops in Seoul (1–5 April) and Busan (4–7 April) overlap",
      link: { type: "stop", id: "busan" },
    });
  });

  test("a Stay not booked that is left outside its Stop is a Conflict too", () => {
    const input = complete();
    // A resize couldn't move it without leaving it no night, so it kept its dates.
    input.stays[1] = stay("s2", "busan", "2027-04-04", "2027-04-05", "planned");
    expect(generateTodos(input).find((t) => t.key === "stay-dates:s2")).toMatchObject({
      kind: "conflict",
      title: "Hotel s2 is planned 4–5 April, but the Stop in Busan is 5–7 April",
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
  const at: Record<string, [number, number]> = {
    seoul: [37.57, 126.98],
    busan: [35.18, 129.08],
    osaka: [34.69, 135.5],
    kyoto: [35.01, 135.77],
    fukuoka: [33.59, 130.4],
    hiroshima: [34.39, 132.46],
    // Between Seoul and Busan.
    daegu: [35.87, 128.6],
    suwon: [37.27, 127.01],
    tokyo: [35.68, 139.76],
  };
  const name = (city: string) => city[0]!.toUpperCase() + city.slice(1);
  const place = (city: string) => ({ lat: at[city]![0], lng: at[city]![1] });
  const inTrip = ["seoul", "busan", "osaka", "kyoto", "fukuoka"];
  const destinations = new Map(
    inTrip.map((c) => [`d-${c}`, { id: `d-${c}`, name: name(c), reachKm: 130, ...place(c) }]),
  );
  const visit = (id: string, date: string, city: string, more: Partial<RouteEntry> = {}): RouteEntry => ({
    id,
    kind: "visit",
    date,
    name: id,
    destinationId: null,
    ...place(city),
    area: {
      key: `d-${city}`,
      name: name(city),
      ...place(city),
      destinationId: inTrip.includes(city) ? `d-${city}` : null,
    },
    dayTripFromId: null,
    ...more,
  });
  const nowhere = { lat: null, lng: null };
  const note = (id: string, date: string): RouteEntry => ({
    id,
    kind: "note",
    date,
    name: id,
    destinationId: null,
    ...nowhere,
    area: null,
    dayTripFromId: null,
  });
  const route = {
    ...complete(),
    trip: { ...trip, startDate: "2027-04-01", endDate: "2027-04-16" },
    stops: [...stops, stop("kyoto", 3, "2027-04-10", "2027-04-14")],
    destinationNames: new Map([...destinationNames, ["d-kyoto", "Kyoto"]]),
    destinations,
  };
  type Input = Parameters<typeof generateTodos>[0];
  const conflicts = (entries: Input["entries"], more: Partial<Input> = {}) =>
    generateTodos({ ...route, ...more, entries }).filter((t) => t.key.startsWith("entry-date:"));

  test("Visits within reach, on the way, at a Stopover or accepted as a Day Trip fit their day", () => {
    const segments = route.segments.map((s) =>
      s.id === "ferry" ? { ...s, stopoverDestinationId: "d-fukuoka" } : s,
    );
    const entries = [
      visit("Gyeongbokgung", "2027-04-03", "seoul"),
      visit("Fushimi Inari", "2027-04-09", "kyoto"),
      visit("Seomun Market", "2027-04-05", "daegu"),
      visit("Hakata ramen", "2027-04-08", "fukuoka"),
      visit("Peace Park", "2027-04-09", "hiroshima", { dayTripFromId: "d-osaka" }),
      note("Pack", "2027-04-09"),
    ];
    expect(conflicts(entries, { segments })).toEqual([]);
    // Within reach of the Stop you leave, though in the other direction.
    expect(conflicts([visit("Suwon", "2027-04-05", "suwon")])).toEqual([]);
    // The way counts on the Travel Day only, and the acceptance only where it was given.
    expect(conflicts([visit("Seomun Market", "2027-04-03", "daegu")])).toHaveLength(1);
    expect(
      conflicts([visit("Peace Park", "2027-04-12", "hiroshima", { dayTripFromId: "d-osaka" })]),
    ).toHaveLength(1);
  });

  test("the reach of the Stop decides what is too far", () => {
    const entries = [visit("Fushimi Inari", "2027-04-09", "kyoto")];
    const reach = (reachKm: number) => ({
      destinations: new Map([...destinations, ["d-osaka", { ...destinations.get("d-osaka")!, reachKm }]]),
    });
    expect(conflicts(entries, reach(50))).toEqual([]);
    expect(conflicts(entries, reach(20))).toHaveLength(1);
  });

  test("Visits of one far area are one Conflict, with a day to move to and whether a Day Trip is likely", () => {
    const [todo, ...rest] = conflicts([
      visit("Jagalchi", "2027-04-12", "busan"),
      visit("Haeundae", "2027-04-12", "busan"),
    ]);
    expect(rest).toEqual([]);
    expect(todo).toMatchObject({
      key: "entry-date:2027-04-12:d-busan",
      title: "2 Busan Visits are on Mon 12 April, but you're in Kyoto, 609 km away",
      link: { type: "day", id: "2027-04-12" },
      conflict: {
        entries: [{ id: "Jagalchi", stopIds: ["busan"] }, { id: "Haeundae" }],
        area: "Busan",
        moveTo: { date: "2027-04-06", stopId: "busan" },
        dayTrip: { fromDestinationId: "d-kyoto", likely: false },
      },
    });
    const [near] = conflicts([visit("Peace Park", "2027-04-09", "hiroshima")]);
    expect(near!.title).toBe("Peace Park (Hiroshima) is on Fri 9 April, but you're in Osaka, 280 km away");
    // No Stop is near Hiroshima, so there is no day to move it to.
    expect(near!.conflict).toMatchObject({ moveTo: null, dayTrip: { likely: true } });
  });

  test("a Visit without a location only conflicts when it is kept with a city you aren't at", () => {
    const pinned = (city: string) => ({ ...nowhere, destinationId: `d-${city}` });
    expect(
      conflicts([
        visit("Eat eel", "2027-04-09", "osaka", pinned("osaka")),
        visit("Buy stamps", "2027-04-09", "osaka", { ...nowhere, area: null }),
      ]),
    ).toEqual([]);
    const [todo] = conflicts([visit("Eat bibimbap", "2027-04-09", "seoul", pinned("seoul"))]);
    expect(todo!.conflict).toMatchObject({ area: "Seoul", moveTo: { stopId: "seoul" } });
  });

  test("Visits before any of their Stops are one Conflict", () => {
    const [todo, ...rest] = conflicts(
      [visit("Jagalchi", "2027-04-01", "busan"), visit("Kinkaku-ji", "2027-04-01", "kyoto")],
      { stops: route.stops.slice(1) },
    );
    expect(rest).toEqual([]);
    expect(todo).toMatchObject({
      key: "entry-date:2027-04-01:early",
      title: "2 Visits are on Thu 1 April, before you reach their city",
      conflict: { area: null, moveTo: null, dayTrip: null },
    });
  });

  test("a day with Visits of many wrong areas is one Conflict", () => {
    const found = conflicts([
      visit("Jagalchi", "2027-04-09", "busan"),
      visit("Bukchon", "2027-04-09", "seoul"),
      visit("Skytree", "2027-04-09", "tokyo"),
    ]);
    expect(found.map((t) => t.title)).toEqual(["3 Visits are on Fri 9 April, but you're in Osaka"]);
  });

  test("days outside the Trip take their notes along", () => {
    const [todo] = conflicts([visit("Gion", "2027-04-17", "kyoto"), note("Pack", "2027-04-17")]);
    expect(todo).toMatchObject({
      key: "entry-date:2027-04-17:outside",
      title: "1 Visit and 1 note are on Sat 17 April, after the Trip ends",
      conflict: { area: null, dayTrip: null },
    });
  });

  test("a Trip without Stops has no wrong places yet", () => {
    expect(conflicts([visit("Gion", "2027-04-03", "kyoto")], { stops: [], legs: [] })).toEqual([]);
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
