import { describe, expect, it } from "vite-plus/test";
import { withOwnSettings } from "./settings.ts";
import type { Overview } from "./trip.ts";

const destination = (id: string, own: object = {}) => ({
  id,
  own: { reachKm: null, currency: null, ...own },
  reachKm: 0,
  currency: "",
});
const overview = {
  trip: { id: "t", name: "Asia" },
  settings: { allTrips: { reachKm: 100, currency: "CHF" }, trip: { reachKm: 200 } },
  destinations: [destination("osaka"), destination("seoul", { reachKm: 60 })],
} as unknown as Overview;
const kmOf = (o: Overview) => o.destinations.map((d) => d.reachKm);

describe("a change shows before the server answered", () => {
  it("of the Trip, on every Stop that inherits it", () => {
    const next = withOwnSettings(overview, { trip: { reachKm: 300 } });
    expect([next.trip.reachKm, kmOf(next)]).toEqual([300, [300, 60]]);
    const back = withOwnSettings(next, { trip: { reachKm: null } });
    expect([back.trip.reachKm, kmOf(back)]).toEqual([100, [100, 60]]);
  });

  it("of one Stop, and back to what the Trip says", () => {
    const next = withOwnSettings(overview, {
      destinationId: "seoul",
      own: { reachKm: null, currency: "KRW" },
    });
    expect(kmOf(next)).toEqual([200, 200]);
    expect(next.destinations.map((d) => d.currency)).toEqual(["CHF", "KRW"]);
    expect(next.trip.currency).toBe("CHF");
  });
});
