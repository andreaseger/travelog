import { describe, expect, test } from "bun:test";
import {
  buildDayPlan,
  DAY_END,
  dayBlocks,
  placesInOrder,
  type PlanEntry,
  type PlanSegment,
  type PlanStay,
} from "../../src/rules/dayplan.ts";
import { type GivenStopover, type NearCity, tripAreas, tripOutings } from "../../src/rules/nearness.ts";
import {
  chosenOptions,
  dayTravel,
  estimateRide,
  legRides,
  type StoredStopover,
} from "../../src/rules/rides.ts";
import type { RouteLeg } from "../../src/rules/route.ts";
import type { SegmentMode } from "../../src/schema/trip.ts";
import { generateTodos } from "../../src/rules/todos.ts";

// One Leg from Onomichi to Kyoto on 20 April, with places on the way and off it.
const date = "2027-04-20";
const spots = {
  onomichi: { lat: 34.409, lng: 133.205 },
  kyoto: { lat: 35.01, lng: 135.77 },
  hiroshima: { lat: 34.39, lng: 132.46 },
  himeji: { lat: 34.83, lng: 134.69 },
};
type Spot = keyof typeof spots;
const cap = (id: string) => id[0]!.toUpperCase() + id.slice(1);
const destination = (id: Spot) => ({ id, name: cap(id), reachKm: 130, ...spots[id] });
const destinations = [destination("onomichi"), destination("kyoto")];
const stops = [
  { id: "s1", position: 0, destinationId: "onomichi", arriveDate: "2027-04-17", departDate: date },
  { id: "s2", position: 1, destinationId: "kyoto", arriveDate: date, departDate: "2027-04-25" },
];
const city = (id: Spot): NearCity => ({ name: cap(id), ...spots[id] });

type OptionSpec = {
  id: string;
  mode?: "train" | "bus" | null;
  status?: string;
  from?: string;
  to?: string;
  segments?: [from: Spot, to: Spot, depart: string, arrive: string, mode?: SegmentMode][];
};
type Spec = {
  /** Visits in the day's order: where, and what they follow. */
  visits?: (Spot | [Spot, string | null])[];
  stored?: { id: string; at: Spot; selected?: string }[];
  options?: OptionSpec[];
  selected?: string;
  today?: string;
};

function build({ visits = [], stored: rows = [], options: specs = [], selected, today }: Spec) {
  const stored: StoredStopover[] = rows.map((r, position) => ({
    id: r.id,
    legId: "leg",
    position,
    name: cap(r.at),
    ...spots[r.at],
    selectedOptionId: r.selected ?? null,
  }));
  const options = specs.map((o) => ({
    id: o.id,
    legId: "leg",
    mode: o.mode === undefined ? ("train" as const) : o.mode,
    bookingStatus: o.status ?? "planned",
    fromStopoverId: o.from ?? null,
    toStopoverId: o.to ?? null,
  }));
  const segments: PlanSegment[] = specs.flatMap((o) =>
    (o.segments ?? []).map(([from, to, departTime, arriveTime, mode = "train"], position) => ({
      id: `${o.id}${position}`,
      legOptionId: o.id,
      position,
      mode,
      fromName: cap(from),
      toName: cap(to),
      fromLat: spots[from].lat,
      fromLng: spots[from].lng,
      toLat: spots[to].lat,
      toLng: spots[to].lng,
      departDate: date,
      departTime,
      departTz: "Asia/Tokyo",
      arriveDate: date,
      arriveTime,
      arriveTz: "Asia/Tokyo",
    })),
  );
  const leg: RouteLeg = { id: "leg", fromStopId: "s1", toStopId: "s2", selectedOptionId: selected ?? null };
  const legs = [{ ...leg, optionIds: chosenOptions(leg, stored, options) }];
  const planned = visits.map((v, position) => {
    const [at, afterBlock] = typeof v === "string" ? [v, null] : v;
    return { id: `${at}${position}`, at, afterBlock, position };
  });
  const ideas = planned.map(({ id, at }) => ({
    id,
    name: `${cap(at)} sight ${id}`,
    destinationId: null,
    priority: "want",
    city: city(at),
    ...spots[at],
  }));
  const given: GivenStopover[] = stored.map(({ id, name, lat, lng }) => ({ key: id, id, name, lat, lng }));
  const chosen = segments.filter((s) => legs[0]!.optionIds.includes(s.legOptionId));
  const { byLeg } = tripOutings({
    stops,
    legs: [{ ...leg, given, segments: chosen }],
    destinations,
    visits: ideas.map((i, position) => ({ ...i, entryId: i.id, date, position, status: "planned" })),
    areas: tripAreas([...ideas, ...ideas.map((i) => ({ ...i, id: `${i.id}-more` }))], destinations),
  });
  const stopovers = byLeg.get("leg") ?? [];
  const travel = dayTravel({
    date,
    stops,
    destinations,
    legs,
    options,
    segments,
    stored,
    stopovers: byLeg,
  });
  const entries: PlanEntry[] = planned.map(({ id, at, afterBlock, position }) => ({
    id,
    kind: "visit",
    position,
    afterBlock,
    anchorTime: null,
    durationMin: 60,
    status: "planned",
    hopMode: null,
    hopMinutes: null,
    idea: { ...spots[at], durationMin: 60 },
  }));
  const stay = (id: string, at: Spot, checkInDate: string, checkOutDate: string): PlanStay => ({
    id,
    ...spots[at],
    checkInDate,
    checkOutDate,
    checkInTime: "15:00",
    checkOutTime: "11:00",
    bookingStatus: "booked",
  });
  const stays = [stay("h1", "onomichi", "2027-04-17", date), stay("h2", "kyoto", date, "2027-04-25")];
  const plan = () =>
    buildDayPlan({ date, tripDayStart: "09:00", stays, selectedSegments: chosen, travel, entries });
  return {
    stopovers: stopovers.map((s) => `${s.name}: ${s.visits.length}`),
    rides: () =>
      legRides(
        leg,
        stopovers,
        stored,
        options.map((o) => ({ ...o, segments: [] })),
      ).map((r) => `${r.from ?? "start"} → ${r.to ?? "end"}: ${r.optionId ?? "-"}`),
    segments: () =>
      legRides(
        leg,
        stopovers,
        stored,
        options.map((o) => ({ ...o, segments: segments.filter((s) => s.legOptionId === o.id) })),
      ).map((r) => r.segmentIds),
    /** The modes of each ride. */
    modes: () =>
      legRides(
        leg,
        stopovers,
        stored,
        options.map((o) => ({ ...o, segments: segments.filter((s) => s.legOptionId === o.id) })),
      ).map((r) => r.modes),
    todos: () =>
      generateTodos({
        trip: { startDate: "2027-04-17", endDate: "2027-04-25", homeName: "Home" },
        stops,
        destinationNames: new Map(destinations.map((d) => [d.id, d.name])),
        stays: [],
        legs,
        options,
        segments,
        stopovers: byLeg,
        stored,
        today,
      })
        .filter((t) => /^(leg-|segment)/.test(t.key))
        .map((t) => t.title),
    plan,
    day: () => plan().items.map((i) => (i.kind === "ride" ? `→ ${i.ride.toName}` : i.key)),
    order: (keys: string[]) =>
      Object.fromEntries(placesInOrder(keys, dayBlocks(date, stays, chosen, travel?.rides), entries, travel)),
  };
}

describe("rides", () => {
  test("a Stopover that follows from Visits leaves what is chosen for the whole Leg alone", () => {
    const leg = build({ visits: ["hiroshima"], options: [{ id: "train" }], selected: "train" });
    expect(leg.stopovers).toEqual(["Hiroshima: 1"]);
    expect(leg.rides().map((r) => r.split(": ")[1])).toEqual(["train", "train"]);
    // One ticket to buy, so one To-do.
    expect(leg.todos()).toEqual(["Book the train Onomichi → Kyoto"]);
  });

  test("each ride has its own choice and To-dos", () => {
    const stored = [{ id: "v", at: "hiroshima" as const }];
    expect(build({ stored }).todos()).toEqual([
      "Choose how to travel Onomichi → Hiroshima",
      "Choose how to travel Hiroshima → Kyoto",
    ]);
    const chosen = build({
      stored: [{ ...stored[0]!, selected: "bus" }],
      options: [
        { id: "train", to: "v", status: "noBooking" },
        { id: "bus", from: "v", mode: "bus" },
      ],
      selected: "train",
    });
    expect(chosen.rides()).toEqual(["start → v: train", "v → end: bus"]);
    expect(chosen.todos()).toEqual(["Book the bus Hiroshima → Kyoto"]);
  });

  test("a new Stopover in the middle of a ride is part of what is chosen for that ride", () => {
    const leg = build({
      visits: ["himeji"],
      stored: [{ id: "v", at: "hiroshima", selected: "evening" }],
      options: [{ id: "evening", from: "v" }],
    });
    expect(leg.stopovers).toEqual(["Hiroshima: 0", "Himeji: 1"]);
    expect(leg.rides().map((r) => r.split(": ")[1])).toEqual(["-", "evening", "evening"]);
  });

  test("nothing new to do for a booked Leg, or once the day is over", () => {
    const booked = { options: [{ id: "train", status: "booked" }], selected: "train" };
    expect(build({ visits: ["hiroshima"], ...booked }).todos()).toEqual([]);
    expect(build({ visits: ["hiroshima"], today: "2027-04-21" }).todos()).toEqual([
      "Choose how to travel Onomichi → Kyoto",
    ]);
  });

  test("a set Stopover and the Visits around it are one, and the set order holds", () => {
    const stored = [
      { id: "a", at: "hiroshima" as const },
      { id: "b", at: "himeji" as const },
    ];
    expect(build({ stored, visits: ["himeji", "hiroshima", "hiroshima"] }).stopovers).toEqual([
      "Hiroshima: 2",
      "Himeji: 1",
    ]);
  });
});

describe("the order of a Travel Day", () => {
  test("a detour the other way lies between its two rides, with an estimate for each", () => {
    const leg = build({ visits: ["hiroshima", "hiroshima"] });
    expect(leg.day()).toEqual(["checkOut", "→ Hiroshima", "hiroshima0", "hiroshima1", "→ Kyoto", "checkIn"]);
    const { items } = leg.plan();
    expect(items[0]!.arrive).toBe("09:00");
    expect(items.at(-1)!.arrive < "17:00").toBe(true);
    expect(items.at(-1)!.arrive > "14:00").toBe(true);
  });

  test("near the city left comes before the ride, near the one reached after check-in", () => {
    const leg = build({ visits: ["kyoto", "hiroshima", "onomichi"] });
    expect(leg.day()).toEqual([
      "checkOut",
      "onomichi2",
      "→ Hiroshima",
      "hiroshima1",
      "→ Kyoto",
      "checkIn",
      "kyoto0",
    ]);
    expect(build({ visits: ["kyoto", "onomichi"] }).day()).toEqual([
      "checkOut",
      "onomichi1",
      "checkIn",
      "kyoto0",
    ]);
  });

  test("two Stopovers have a ride between them", () => {
    expect(build({ visits: ["hiroshima", "himeji"] }).day()).toEqual([
      "checkOut",
      "→ Hiroshima",
      "hiroshima0",
      "→ Himeji",
      "himeji1",
      "→ Kyoto",
      "checkIn",
    ]);
  });

  test("a through booking with a change there has the Visits between its Segments", () => {
    const leg = build({
      visits: ["hiroshima"],
      options: [
        {
          id: "t",
          status: "booked",
          segments: [
            ["onomichi", "hiroshima", "09:00", "10:10"],
            ["hiroshima", "kyoto", "18:00", "19:40"],
          ],
        },
      ],
      selected: "t",
    });
    expect(leg.day()).toEqual(["checkOut", "segment:t0", "hiroshima0", "segment:t1", "checkIn"]);
  });

  test("with only the evening train booked, the ride out is estimated and the day starts as usual", () => {
    const leg = build({
      visits: ["hiroshima"],
      options: [{ id: "t", status: "booked", segments: [["hiroshima", "kyoto", "18:00", "19:40"]] }],
      selected: "t",
    });
    expect(leg.day()).toEqual(["checkOut", "→ Hiroshima", "hiroshima0", "segment:t0", "checkIn"]);
    expect(leg.plan().start).toBe("09:00");
  });

  test("a direct booking leaves the time before it when it goes in the evening, else after it", () => {
    const direct = (depart: string, arrive: string) =>
      build({
        visits: ["hiroshima"],
        options: [{ id: "t", segments: [["onomichi", "kyoto", depart, arrive]] }],
        selected: "t",
      }).day();
    expect(direct("18:00", "19:40")).toEqual([
      "checkOut",
      "→ Hiroshima",
      "hiroshima0",
      "segment:t0",
      "checkIn",
    ]);
    expect(direct("09:00", "10:40")).toEqual(["checkOut", "segment:t0", "hiroshima0", "checkIn"]);
  });

  test("every new Visit used to end up after check-in; one put elsewhere by hand stays there", () => {
    expect(build({ visits: [["hiroshima", "checkIn"]] }).day()).toEqual([
      "checkOut",
      "→ Hiroshima",
      "hiroshima0",
      "→ Kyoto",
      "checkIn",
    ]);
    expect(
      build({
        visits: [
          ["kyoto", "checkOut"],
          ["hiroshima", DAY_END],
        ],
      }).day(),
    ).toEqual(["checkOut", "kyoto0", "→ Hiroshima", "→ Kyoto", "checkIn", "hiroshima1"]);
  });

  test("a new order only stores what differs from where a Visit goes by itself", () => {
    const leg = build({ visits: ["hiroshima", "hiroshima", "kyoto"] });
    const natural = ["checkOut", "ride:0", "hiroshima1", "hiroshima0", "ride:1", "checkIn", "kyoto2"];
    expect(leg.order(natural)).toEqual({ hiroshima1: null, hiroshima0: null, kyoto2: null });
    const byHand = ["checkOut", "kyoto2", "ride:0", "hiroshima0", "ride:1", "checkIn", "hiroshima1"];
    expect(leg.order(byHand)).toEqual({ kyoto2: "checkOut", hiroshima0: null, hiroshima1: DAY_END });
  });
});

test("a ride takes about as long as the train, not as the local bus", () => {
  const minutes = estimateRide(spots.hiroshima, spots.kyoto);
  expect(minutes).toBeGreaterThan(110);
  expect(minutes).toBeLessThan(180);
});

describe("the Segments of one booking for several rides", () => {
  const via = { stored: [{ id: "h", at: "hiroshima" as const }], selected: "t" };
  test("go with the ride they are travelled on", () => {
    const changing = build({
      ...via,
      options: [
        {
          id: "t",
          segments: [
            ["onomichi", "hiroshima", "09:00", "10:00"],
            ["hiroshima", "himeji", "17:00", "18:00"],
            ["himeji", "kyoto", "18:10", "19:00"],
          ],
        },
      ],
    });
    expect(changing.segments()).toEqual([["t0"], ["t1", "t2"]]);
  });

  test("stay together when it runs straight through", () => {
    const direct = build({
      ...via,
      options: [{ id: "t", segments: [["onomichi", "kyoto", "17:00", "19:00"]] }],
    });
    expect(direct.segments()).toEqual([["t0"], []]);
  });

  const modes = (mode: OptionSpec["mode"], ...segments: NonNullable<OptionSpec["segments"]>) => {
    const leg = build({ ...via, options: [{ id: "t", mode, segments }] });
    return { segments: leg.segments(), modes: leg.modes() };
  };

  test("say how each ride is travelled, one mode for each of them", () => {
    expect(
      modes(
        "train",
        ["onomichi", "himeji", "08:00", "09:00", "train"],
        ["himeji", "hiroshima", "09:10", "10:00", "train"],
        ["hiroshima", "kyoto", "17:00", "21:00", "car"],
      ),
    ).toEqual({ segments: [["t0", "t1"], ["t2"]], modes: [["train", "train"], ["car"]] });
  });

  test("leave a ride nothing is entered for yet to the tag", () => {
    const first = ["onomichi", "hiroshima", "09:00", "10:00", "bus"] as const;
    expect(modes("train", [...first])).toEqual({ segments: [["t0"], []], modes: [["bus"], ["train"]] });
    expect(modes(null, [...first]).modes).toEqual([["bus"], []]);
    expect(modes("train", ["hiroshima", "kyoto", "17:00", "21:00", "car"])).toEqual({
      segments: [[], ["t0"]],
      modes: [["train"], ["car"]],
    });
    // Both Segments are before the Stopover, so neither is the ride after it.
    expect(
      modes(
        "train",
        ["onomichi", "himeji", "08:00", "09:00", "bus"],
        ["himeji", "hiroshima", "09:10", "10:00", "car"],
      ).modes,
    ).toEqual([["bus", "car"], ["train"]]);
  });

  test("speak for every ride when they can't be told apart", () => {
    expect(modes("train", ["onomichi", "kyoto", "17:00", "19:00", "bus"]).modes).toEqual([["bus"], ["bus"]]);
  });
});
