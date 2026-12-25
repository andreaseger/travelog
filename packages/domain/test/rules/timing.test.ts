import { describe, expect, test } from "bun:test";
import { minutesToTime } from "../../src/rules/dates.ts";
import {
  buildDayPlan,
  DAY_START,
  type PlanEntry,
  type PlanSegment,
  type PlanStay,
} from "../../src/rules/dayplan.ts";
import { computeTimes } from "../../src/rules/timing.ts";
import { segment } from "./fixtures.ts";

describe("computeTimes", () => {
  test("an Anchor makes you wait when early and pushes every later entry", () => {
    const { items, warnings } = computeTimes({
      start: "09:00",
      items: [
        { key: "stay", hopMinutes: 0, durationMinutes: 0 },
        { key: "museum", hopMinutes: 20, durationMinutes: 60 },
        { key: "lunch", hopMinutes: 10, durationMinutes: 60, anchor: "12:00" },
        { key: "park", hopMinutes: 15, durationMinutes: 30 },
      ],
    });
    expect(items.map((i) => `${i.key} ${i.arrive}-${i.leave}`)).toEqual([
      "stay 09:00-09:00",
      "museum 09:20-10:20",
      "lunch 12:00-13:00",
      "park 13:15-13:45",
    ]);
    expect(warnings).toEqual([]);
  });

  test("after a missed Anchor the day goes on from the late arrival, so a later miss shows too", () => {
    const { items, warnings } = computeTimes({
      start: "16:00",
      items: [
        { key: "hike", hopMinutes: 0, durationMinutes: 210 },
        { key: "dinner", hopMinutes: 30, durationMinutes: 90, anchor: "19:00" },
        { key: "show", hopMinutes: 15, durationMinutes: 120, anchor: "21:00" },
      ],
    });
    // Dinner keeps its own time on the row, but you only sit down at 20:00 and leave at 21:30.
    expect(items[1]!.arrive).toBe("19:00");
    expect(items[1]!.leave).toBe("21:30");
    expect(warnings).toEqual([
      { kind: "lateForAnchor", key: "dinner", minutes: 60 },
      { kind: "lateForAnchor", key: "show", minutes: 45 },
    ]);
  });

  test("an Anchor and an end time after midnight belong to the next day", () => {
    const { items, warnings } = computeTimes({
      start: "18:00",
      end: "01:00",
      items: [
        { key: "dinner", hopMinutes: 0, durationMinutes: 180, anchor: "21:00" },
        { key: "bar", hopMinutes: 20, durationMinutes: 60, anchor: "00:30" },
      ],
    });
    expect(items.map((i) => `${i.key} ${i.arrive}-${i.leave}`)).toEqual([
      "dinner 21:00-00:00+1",
      "bar 00:30+1-01:30+1",
    ]);
    expect(warnings).toEqual([{ kind: "pastDayEnd", minutes: 30 }]);
  });

  test("warns when the day runs past its end time, and shows times past midnight as +1", () => {
    const { items, warnings } = computeTimes({
      start: "20:00",
      end: "23:00",
      items: [
        { key: "a", hopMinutes: 0, durationMinutes: 180 },
        { key: "b", hopMinutes: 30, durationMinutes: 45 },
      ],
    });
    expect(items[1]!.leave).toBe("00:15+1");
    expect(warnings).toEqual([{ kind: "pastDayEnd", minutes: 75 }]);
  });

  test("arriving after a deadline such as check-out warns without waiting for it", () => {
    const { items, warnings } = computeTimes({
      start: "10:00",
      items: [
        { key: "breakfast", hopMinutes: 0, durationMinutes: 90 },
        { key: "checkOut", hopMinutes: 10, durationMinutes: 0, deadline: "11:00" },
      ],
    });
    expect(items[1]!.arrive).toBe("11:40");
    expect(warnings).toEqual([{ kind: "pastDeadline", key: "checkOut", minutes: 40 }]);
  });
});

describe("buildDayPlan", () => {
  const myeongdong = { lat: 37.5609, lng: 126.9862 };
  const gyeongbokgung = { lat: 37.5796, lng: 126.977 };
  const nearby = { lat: 37.5615, lng: 126.9868 };

  const hotel = (over: Partial<PlanStay> = {}): PlanStay => ({
    id: "h1",
    ...myeongdong,
    placeRef: null,
    checkInDate: "2027-04-02",
    checkOutDate: "2027-04-06",
    checkInTime: "15:00",
    checkOutTime: "11:00",
    bookingStatus: "booked",
    ...over,
  });

  const visit = (
    id: string,
    position: number,
    place: { lat: number; lng: number } | null,
    over: Partial<PlanEntry> = {},
  ): PlanEntry => ({
    id,
    kind: "visit",
    position,
    afterBlock: null,
    anchorTime: null,
    durationMin: null,
    status: "planned",
    hopMode: null,
    hopMinutes: null,
    idea: place ? { ...place, durationMin: 60 } : { lat: null, lng: null, durationMin: 60 },
    ...over,
  });

  test("a normal day starts at the Trip default from the Stay and ends back there", () => {
    const plan = buildDayPlan({
      date: "2027-04-03",
      tripDayStart: "09:00",
      stays: [hotel()],
      selectedSegments: [],
      entries: [visit("palace", 0, gyeongbokgung), visit("cafe", 1, nearby)],
    });
    expect(plan.items.map((i) => i.key)).toEqual(["stay:start", "palace", "cafe", "stay:end"]);
    expect(plan.items[0]!.arrive).toBe("09:00");
    const toPalace = plan.items[1]!.hop!;
    expect(toPalace.source).toBe("estimate");
    expect(toPalace.mode).toBe("transit");
    expect(plan.items[1]!.arriveMinutes).toBe(9 * 60 + toPalace.minutes);
    // Back from the cafe to the hotel next door is a short walk.
    expect(plan.items[3]!.hop!.mode).toBe("walk");
    expect(plan.totals.transitMinutes).toBeGreaterThan(0);
  });

  test("the Day's own start time wins, and an entry can't go before leaving the Stay", () => {
    const plan = buildDayPlan({
      date: "2027-04-03",
      tripDayStart: "09:00",
      dayStartOverride: "07:30",
      stays: [hotel()],
      selectedSegments: [],
      entries: [visit("sunrise", 0, gyeongbokgung, { afterBlock: DAY_START })],
    });
    expect(plan.items.map((i) => i.key)).toEqual(["stay:start", "sunrise", "stay:end"]);
    expect(plan.start).toBe("07:30");
  });

  test("a skipped Visit takes no time, and a manual Hop wins over the estimate", () => {
    const plan = buildDayPlan({
      date: "2027-04-03",
      tripDayStart: "09:00",
      stays: [hotel()],
      selectedSegments: [],
      entries: [
        visit("skipped", 0, gyeongbokgung, { status: "skipped", durationMin: 180 }),
        visit("cafe", 1, nearby, { hopMinutes: 25, hopMode: "taxi" }),
      ],
    });
    expect(plan.items[1]!.hop).toBeNull();
    expect(plan.items[2]!.hop).toEqual({ mode: "taxi", minutes: 25, meters: null, source: "manual" });
    expect(plan.items[2]!.arrive).toBe("09:25");
  });

  test("a cached route wins over the distance estimate", () => {
    const plan = buildDayPlan({
      date: "2027-04-03",
      tripDayStart: "09:00",
      stays: [hotel()],
      selectedSegments: [],
      entries: [visit("palace", 0, gyeongbokgung)],
      lookupRoute: (_from, to, mode) =>
        to.lat === gyeongbokgung.lat && mode === "transit"
          ? { mode: "transit", minutes: 17, meters: 4100, source: "google" }
          : null,
    });
    expect(plan.items[1]!.hop).toEqual({ mode: "transit", minutes: 17, meters: 4100, source: "google" });
  });

  test("a Hop goes by the travel mode of the Destination it starts from; its own mode wins", () => {
    const seoul = { id: "seoul", lat: 37.5665, lng: 126.978, reachKm: 130, travelMode: "taxi" as const };
    const suwon = { id: "suwon", lat: 37.2636, lng: 127.0286, reachKm: 130, travelMode: "car" as const };
    const fortress = { lat: 37.2871, lng: 127.0119 };
    const folkVillage = { lat: 37.2588, lng: 127.1181 };
    const modes = (entries: PlanEntry[], elsewhere: "walk" | "transit" = "transit") =>
      buildDayPlan({
        date: "2027-04-03",
        tripDayStart: "09:00",
        stays: [hotel()],
        selectedSegments: [],
        entries,
        travelModes: { destinations: [seoul, suwon], elsewhere },
      }).items.map((i) => i.hop?.mode ?? null);
    // Out from Seoul by taxi, around Suwon and back by car.
    expect(modes([visit("a", 0, fortress), visit("b", 1, folkVillage)])).toEqual([
      null,
      "taxi",
      "car",
      "car",
    ]);
    const kept = visit("b", 1, folkVillage, {
      idea: { ...folkVillage, durationMin: 60, destinationId: "seoul" },
    });
    expect(modes([visit("a", 0, fortress, { hopMode: "transit" }), kept])).toEqual([
      null,
      "transit",
      "car",
      "taxi",
    ]);
  });

  describe("on a Travel Day", () => {
    const busanHotel = hotel({
      id: "h2",
      lat: 35.1151,
      lng: 129.0403,
      checkInDate: "2027-04-06",
      checkOutDate: "2027-04-09",
      checkInTime: "15:00",
    });
    const seg = (
      id: string,
      position: number,
      depart: string,
      arrive: string,
      from: [number, number],
      to: [number, number],
    ): PlanSegment => ({
      ...segment(id, "o", ["2027-04-06", depart], ["2027-04-06", arrive], position),
      fromLat: from[0],
      fromLng: from[1],
      toLat: to[0],
      toLng: to[1],
    });
    const seoulStation: [number, number] = [37.5547, 126.9707];
    const daejeon: [number, number] = [36.3324, 127.4342];
    const busanStation: [number, number] = [35.1151, 129.0414];
    const segments = [
      seg("ktx-2", 1, "15:00", "16:10", daejeon, busanStation),
      seg("ktx-1", 0, "10:00", "11:00", seoulStation, daejeon),
    ];

    test("it runs check-out → Segments → check-in and starts in time for the first train", () => {
      const early = seg("early", 0, "07:30", "10:10", seoulStation, busanStation);
      const plan = buildDayPlan({
        date: "2027-04-06",
        tripDayStart: "09:00",
        stays: [hotel(), busanHotel],
        selectedSegments: [early],
        entries: [],
      });
      expect(plan.items.map((i) => i.key)).toEqual(["checkOut", "segment:early", "checkIn"]);
      // Check-out "by 11:00" is a deadline: you leave the hotel just in time for the 07:30 train.
      const toStation = plan.items[1]!.hop!.minutes;
      expect(plan.start).toBe(minutesToTime(7 * 60 + 30 - toStation));
      expect(plan.items[0]!.arrive).toBe(plan.start);
      expect(plan.items[1]!.arrive).toBe("07:30");
      expect(plan.warnings).toEqual([]);
    });

    test("a later train starts the day at check-out, or at the usual time from a Stay you keep", () => {
      const late = seg("late", 0, "14:00", "16:40", seoulStation, busanStation);
      const checkingOut = buildDayPlan({
        date: "2027-04-06",
        tripDayStart: "09:00",
        stays: [hotel(), busanHotel],
        selectedSegments: [late],
        entries: [],
      });
      expect(checkingOut.start).toBe("11:00");
      expect(checkingOut.warnings).toEqual([]);

      // A Day Trip by train from the hotel you sleep in again tonight.
      const dayTrip = buildDayPlan({
        date: "2027-04-04",
        tripDayStart: "09:00",
        stays: [hotel()],
        selectedSegments: [{ ...late, departDate: "2027-04-04", arriveDate: "2027-04-04" }],
        entries: [],
      });
      expect(dayTrip.items.map((i) => i.key)).toEqual(["stay:start", "segment:late", "stay:end"]);
      expect(dayTrip.start).toBe("09:00");
    });

    test("a Visit after a Segment stays in the arrival city when blocks come or go", () => {
      const ktx = seg("ktx", 0, "10:00", "12:40", seoulStation, busanStation);
      const tower = visit("tower", 0, { lat: 35.1007, lng: 129.0323 }, { afterBlock: "segment:ktx" });
      const day = (stays: PlanStay[], selectedSegments: PlanSegment[]) =>
        buildDayPlan({
          date: "2027-04-06",
          tripDayStart: "09:00",
          stays,
          selectedSegments,
          entries: [tower],
        }).items.map((i) => i.key);

      expect(day([busanHotel], [ktx])).toEqual(["segment:ktx", "tower", "checkIn"]);
      // Adding the Seoul hotel adds check-out before the train; the Visit stays in Busan.
      expect(day([hotel(), busanHotel], [ktx])).toEqual(["checkOut", "segment:ktx", "tower", "checkIn"]);
      // Another Leg Option with two Segments: the Visit follows the last of them.
      const fly = seg("fly", 0, "09:00", "10:05", seoulStation, [35.1795, 128.9382]);
      const bus = seg("bus", 1, "10:30", "11:10", [35.1795, 128.9382], busanStation);
      expect(day([hotel(), busanHotel], [fly, bus])).toEqual([
        "checkOut",
        "segment:fly",
        "segment:bus",
        "tower",
        "checkIn",
      ]);
    });

    test("Visits sit before check-out, at a Stopover between Segments, or after check-in", () => {
      const plan = buildDayPlan({
        date: "2027-04-06",
        tripDayStart: "09:00",
        dayStartOverride: "07:00",
        stays: [hotel(), busanHotel],
        selectedSegments: segments,
        entries: [
          visit("dinner", 0, { lat: 35.1, lng: 129.03 }),
          visit("market", 1, { lat: 36.33, lng: 127.43 }, { afterBlock: "segment:ktx-1", durationMin: 120 }),
          visit("breakfast", 2, nearby, { afterBlock: DAY_START, durationMin: 45 }),
        ],
      });
      expect(plan.items.map((i) => i.key)).toEqual([
        "breakfast",
        "checkOut",
        "segment:ktx-1",
        "market",
        "segment:ktx-2",
        "checkIn",
        "dinner",
      ]);
      // Leaving the train at Daejeon at 11:00, the market Hop starts from the arrival station.
      expect(plan.items[3]!.arriveMinutes).toBe(11 * 60 + plan.items[3]!.hop!.minutes);
      expect(plan.warnings).toEqual([]);
    });
  });

  test("the day after an overnight Segment starts at the landing, with Visits after it", () => {
    const incheon: [number, number] = [37.4602, 126.4407];
    const overnight: PlanSegment = {
      ...segment("vie-icn", "o", ["2027-04-01", "19:25", "Europe/Vienna"], ["2027-04-02", "14:15"]),
      fromLat: 48.1103,
      fromLng: 16.5697,
      toLat: incheon[0],
      toLng: incheon[1],
    };
    const plan = buildDayPlan({
      date: "2027-04-02",
      tripDayStart: "09:00",
      dayStartOverride: "08:00",
      stays: [hotel({ checkInDate: "2027-04-02" })],
      selectedSegments: [overnight],
      entries: [visit("palace", 0, gyeongbokgung, { afterBlock: DAY_START })],
    });
    expect(plan.items.map((i) => i.key)).toEqual(["arrival:vie-icn", "palace", "checkIn"]);
    expect(plan.start).toBe("14:15");
    const palace = plan.items[1]!;
    expect(palace.arriveMinutes).toBe(14 * 60 + 15 + palace.hop!.minutes);
    expect(plan.warnings).toEqual([]);
  });
});
