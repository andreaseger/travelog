import { tripAreas } from "@travelog/domain/rules";
import { describe, expect, test } from "vite-plus/test";
import type { Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import { ideaSections, placeText, planFrom, stopPosition } from "./ideaAreas.ts";

const places = {
  beijing: [39.9, 116.4],
  datong: [40.09, 113.3],
  pingyao: [37.2, 112.18],
  xian: [34.27, 108.95],
} as const;
const destination = (id: keyof typeof places) => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  lat: places[id][0],
  lng: places[id][1],
  reachKm: 130,
});
const overview = (...stops: (keyof typeof places)[]) =>
  ({
    destinations: (Object.keys(places) as (keyof typeof places)[])
      .filter((id) => id !== "xian" || stops.includes("xian"))
      .map(destination),
    stops: stops.map((id, i) => ({ id: `stop-${id}`, destinationId: id, number: i + 1 })),
    legs: [],
  }) as unknown as Overview;
const idea = (name: string, at?: [number, number], city?: string) =>
  ({
    id: name,
    name,
    destinationId: null,
    lat: at?.[0] ?? null,
    lng: at?.[1] ?? null,
    city: city && at ? { name: city, lat: at[0], lng: at[1] } : null,
    priority: "want",
    visits: [],
  }) as unknown as Idea;

const ideas = [
  idea("Forbidden City", [39.916, 116.397]),
  idea("Mutianyu", [40.43, 116.56]),
  idea("Wutai", [38.98, 113.0]),
  idea("Terracotta Army", [34.38, 109.27], "Xi'an"),
  idea("Goose Pagoda", [34.38, 109.27], "Xi'an"),
  idea("Eat hotpot"),
];
const sectionsOf = (trip: Overview) => ideaSections(trip, ideas, tripAreas(ideas, trip.destinations));
const names = (groups: { area: { name: string } }[]) => groups.map((g) => g.area.name);

describe("the Ideas view's sections", () => {
  test("areas no Stop covers come first: on the way, then on their own; near and in Stops after", () => {
    const trip = overview("beijing", "datong", "pingyao");
    const { open, near, inStops, placeless } = sectionsOf(trip);
    // Wutai is 125 km from Datong, so it is near it although it is also on the way.
    expect(names(open)).toEqual(["Xi'an"]);
    expect(near.map((g) => [g.area.name, placeText(trip, g.place)])).toEqual([
      ["Mutianyu", expect.stringMatching(/^\d+ km from Beijing$/)],
      ["Wutai", expect.stringMatching(/^\d+ km from Datong$/)],
    ]);
    expect(names(inStops)).toEqual(["Beijing"]);
    expect(placeless.map((i) => i.name)).toEqual(["Eat hotpot"]);
    // A Stop there goes after the nearest one, and only near areas can be planned from a Stop.
    expect(stopPosition(trip, open[0]!.place)).toBe(3);
    expect(planFrom(open[0]!.place)).toBeNull();
    expect(planFrom(near[0]!.place)).toBe("stop-beijing");
  });

  test("between two Stops out of both their reach it is on the way, and becomes a Stop there", () => {
    const trip = overview("beijing", "datong", "pingyao");
    trip.destinations.forEach((d) => (d.reachKm = 50));
    const { open } = sectionsOf(trip);
    expect(names(open)).toEqual(["Wutai", "Xi'an", "Mutianyu"]);
    expect(placeText(trip, open[0]!.place)).toBe("On the way Datong → Pingyao");
    expect(stopPosition(trip, open[0]!.place)).toBe(2);
    expect(planFrom(open[0]!.place)).toBe("stop-datong");
  });

  test("without Stops every area is open, and Destinations without Ideas are kept in sight", () => {
    const trip = overview();
    const { open, near, inStops } = sectionsOf(trip);
    expect([near, inStops]).toEqual([[], []]);
    expect(names(open)).toEqual(["Xi'an", "Beijing", "Mutianyu", "Wutai", "Datong", "Pingyao"]);
    expect(placeText(trip, open[0]!.place)).toBeNull();
    expect(stopPosition(trip, open[0]!.place)).toBe(0);
  });
});
