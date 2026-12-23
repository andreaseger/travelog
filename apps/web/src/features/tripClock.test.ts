import { describe, expect, test } from "vite-plus/test";
import type { Overview } from "../data/trip.ts";
import { localNow, tripClock, tripTimeZone } from "./tripClock.ts";

type Place = { name: string; timeZone: string; from: string; to: string };
type Arrival = { date: string; time: string; tz: string };

/** A Trip from Vienna through `places`, with the Leg into each place arriving at `arrivals[i]`. */
function trip(places: Place[], arrivals: (Arrival | null)[] = []): Overview {
  const stops = places.map((p, i) => ({
    id: `s${i}`,
    number: i + 1,
    destinationId: `d${i}`,
    arriveDate: p.from,
    departDate: p.to,
  }));
  const legs = stops.slice(1).map((to, i) => {
    const arrival = arrivals[i + 1];
    return {
      id: `l${i}`,
      fromStopId: stops[i]!.id,
      toStopId: to.id,
      selected: arrival && {
        segments: [{ arriveDate: arrival.date, arriveTime: arrival.time, arriveTz: arrival.tz }],
      },
    };
  });
  return {
    trip: { homeTimeZone: "Europe/Vienna" },
    destinations: places.map((p, i) => ({ id: `d${i}`, name: p.name, timeZone: p.timeZone })),
    stops,
    legs,
  } as unknown as Overview;
}

const at = (iso: string) => new Date(iso);

describe("localNow", () => {
  test("gives the date and minutes in the zone, not the device's", () => {
    expect(localNow(at("2026-12-18T16:30:00Z"), "Asia/Tokyo")).toEqual({ date: "2026-12-19", minutes: 90 });
    expect(localNow(at("2026-12-18T16:30:00Z"), "America/Los_Angeles")).toEqual({
      date: "2026-12-18",
      minutes: 8 * 60 + 30,
    });
  });
});

describe("tripTimeZone", () => {
  const osaka = { name: "Osaka", timeZone: "Asia/Tokyo", from: "2026-12-19", to: "2026-12-22" };

  test("a Stop is under way by today in its own zone", () => {
    // 01:00 on the 19th in Osaka, still the 18th in Vienna and on a device in California.
    const overview = trip([osaka]);
    expect(tripTimeZone(overview, at("2026-12-18T16:00:00Z"))).toBe("Asia/Tokyo");
    expect(tripClock(overview, at("2026-12-18T16:00:00Z"))).toEqual({
      date: "2026-12-19",
      minutes: 60,
      timeZone: "Asia/Tokyo",
    });
  });

  test("outside every Stop, the traveller is at Home", () => {
    const overview = trip([osaka]);
    expect(tripTimeZone(overview, at("2026-12-17T12:00:00Z"))).toBe("Europe/Vienna");
    expect(tripTimeZone(overview, at("2026-12-23T12:00:00Z"))).toBe("Europe/Vienna");
  });

  describe("on a Travel Day", () => {
    const bangkok = { name: "Bangkok", timeZone: "Asia/Bangkok", from: "2026-12-10", to: "2026-12-14" };
    const tokyo = { name: "Tokyo", timeZone: "Asia/Tokyo", from: "2026-12-14", to: "2026-12-20" };
    const lands = { date: "2026-12-14", time: "18:00", tz: "Asia/Tokyo" };

    test("the departure Stop's zone holds until the Leg arrives", () => {
      const overview = trip([bangkok, tokyo], [null, lands]);
      // 15:00 in Bangkok, 17:00 in Tokyo: still on the way.
      expect(tripClock(overview, at("2026-12-14T08:00:00Z"))).toMatchObject({
        timeZone: "Asia/Bangkok",
        minutes: 15 * 60,
      });
      // 18:30 in Tokyo: arrived.
      expect(tripClock(overview, at("2026-12-14T09:30:00Z"))).toMatchObject({
        timeZone: "Asia/Tokyo",
        minutes: 18 * 60 + 30,
      });
    });

    test("without a selected Leg Option, the departure Stop's zone holds all day", () => {
      const overview = trip([bangkok, tokyo]);
      expect(tripTimeZone(overview, at("2026-12-14T14:00:00Z"))).toBe("Asia/Bangkok");
      expect(tripTimeZone(overview, at("2026-12-14T18:00:00Z"))).toBe("Asia/Tokyo");
    });

    test("across the date line, each Stop's dates are read in its own zone", () => {
      const honolulu = {
        name: "Honolulu",
        timeZone: "Pacific/Honolulu",
        from: "2026-12-15",
        to: "2026-12-18",
      };
      const tokyoNext = { ...tokyo, from: "2026-12-19", to: "2026-12-22" };
      const overview = trip(
        [honolulu, tokyoNext],
        [null, { date: "2026-12-19", time: "18:00", tz: "Asia/Tokyo" }],
      );
      // 10:00 on the 18th in Honolulu is 05:00 on the 19th in Tokyo: both Stops are under way.
      expect(tripClock(overview, at("2026-12-18T20:00:00Z"))).toEqual({
        date: "2026-12-18",
        minutes: 10 * 60,
        timeZone: "Pacific/Honolulu",
      });
      // Landed in Tokyo at 18:00 on the 19th.
      expect(tripClock(overview, at("2026-12-19T09:30:00Z"))).toMatchObject({
        date: "2026-12-19",
        timeZone: "Asia/Tokyo",
      });
    });
  });
});
