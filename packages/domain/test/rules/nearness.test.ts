import { describe, expect, test } from "bun:test";
import {
  type Area,
  areaOnRoute,
  ideasAround,
  isOnTheWay,
  type NearCity,
  type NearIdea,
  outingText,
  tripAreas,
  tripOutings,
} from "../../src/rules/nearness.ts";

const at = (lat: number, lng: number) => ({ lat, lng });
const cities = {
  osaka: at(34.69, 135.5),
  kyoto: at(35.01, 135.77),
  nara: at(34.685, 135.805),
  himeji: at(34.83, 134.69),
  hiroshima: at(34.39, 132.46),
};
const destination = (id: keyof typeof cities, reachKm = 130) => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  reachKm,
  ...cities[id],
});
const osaka = destination("osaka");
const kyoto = destination("kyoto");
const hiroshima = destination("hiroshima");
const nara: NearCity = { name: "Nara", ...cities.nara };
const himeji: NearCity = { name: "Himeji", ...cities.himeji };

const idea = (
  id: string,
  [lat, lng]: [number, number] | [null, null],
  more: Partial<NearIdea> = {},
): NearIdea => ({ id, name: id, destinationId: null, priority: "want", city: null, lat, lng, ...more });

const castle = idea("Osaka Castle", [34.687, 135.526]);
const inari = idea("Fushimi Inari", [34.967, 135.773]);
const deer = idea("Deer Park", [34.685, 135.843], { city: nara });
const todaiji = idea("Todai-ji", [34.689, 135.84], { city: nara });
const white = idea("Himeji Castle", [34.839, 134.694], { city: himeji });
const dome = idea("Atomic Bomb Dome", [34.395, 132.453]);
const eel = idea("Eat eel", [null, null], { destinationId: "osaka" });

const around = (
  from: typeof osaka,
  ideas: NearIdea[],
  next: typeof osaka | null = null,
  all = [osaka, kyoto],
) => {
  const { city, near, onTheWay } = ideasAround({
    destination: from,
    next,
    ideas,
    areas: tripAreas(ideas, all),
  });
  const show = (groups: typeof near) =>
    groups.map((g) => `${g.area.name} ${Math.round(g.km)}: ${g.ideas.map((i) => i.name).join(", ")}`);
  return { city: city.map((i) => i.name), near: show(near), onTheWay: show(onTheWay) };
};

describe("Ideas around a Stop", () => {
  const all = [castle, inari, deer, todaiji, white, dome, eel];

  test("the city first, then the areas within reach by distance", () => {
    expect(around(osaka, all)).toEqual({
      city: ["Osaka Castle", "Eat eel"],
      near: [
        "Nara 31: Deer Park, Todai-ji",
        "Kyoto 43: Fushimi Inari",
        // Alone in its area, so it goes by its own name.
        "Himeji Castle 75: Himeji Castle",
      ],
      onTheWay: [],
    });
  });

  test("an Idea near two Stops shows in both", () => {
    expect(around(kyoto, all).near).toContain("Nara 37: Deer Park, Todai-ji");
    expect(around(osaka, all).near).toContain("Nara 31: Deer Park, Todai-ji");
  });

  test("a smaller reach leaves the far ones out, a larger one brings them in", () => {
    expect(around(destination("osaka", 35), all).near).toEqual(["Nara 31: Deer Park, Todai-ji"]);
    expect(around(destination("osaka", 20), all).near).toEqual([]);
    expect(around(destination("osaka", 300), all).near.at(-1)).toBe("Atomic Bomb Dome 281: Atomic Bomb Dome");
  });

  test("beyond the reach, a small detour on the way to the next Stop counts", () => {
    const short = destination("osaka", 50);
    expect(around(short, all, hiroshima).onTheWay).toEqual(["Himeji Castle 75: Himeji Castle"]);
    expect(around(short, all, kyoto).onTheWay).toEqual([]);
  });

  test("an Idea kept with a Destination counts as in it, and still shows where it is", () => {
    const pinned = { ...deer, destinationId: "kyoto" };
    expect(around(kyoto, [pinned]).city).toEqual(["Deer Park"]);
    expect(around(osaka, [pinned]).near).toEqual(["Kyoto 43: Deer Park"]);
  });

  test("a detour of about an eighth is still on the way", () => {
    expect(isOnTheWay(cities.himeji, cities.osaka, cities.hiroshima)).toBe(true);
    expect(isOnTheWay(cities.nara, cities.osaka, cities.hiroshima)).toBe(false);
    expect(isOnTheWay(cities.himeji, cities.osaka, cities.osaka)).toBe(false);
  });
});

describe("areas", () => {
  const names = (ideas: NearIdea[]) => {
    const areas = tripAreas(ideas, [osaka]);
    return Object.fromEntries(ideas.map((i) => [i.name, areas.get(i.id)?.name]));
  };

  test("without a listed city, Ideas close together are named after the most important one", () => {
    const remote = [
      idea("Tea house", [30.1, 100.1]),
      idea("Lake", [30.12, 100.12], { priority: "must" }),
      idea("Pass", [31, 101]),
    ];
    const expected = { "Tea house": "Lake", Lake: "Lake", Pass: "Pass" };
    expect(names(remote)).toEqual(expected);
    // The order they come in changes nothing.
    expect(names(remote.toReversed())).toEqual(expected);
  });

  test("a town that is only the nearest one doesn't name the area", () => {
    const nanto: NearCity = { name: "Nanto", lat: 36.51, lng: 136.89 };
    const matsumoto: NearCity = { name: "Matsumoto", lat: 36.238, lng: 137.97 };
    const village = [
      idea("Ogimachi viewpoint", [36.26, 136.907], { city: nanto }),
      idea("Shirakawa-go", [36.257, 136.906], { city: nanto, priority: "must" }),
    ];
    const cluster = [
      idea("Matsumoto Castle", [36.2386, 137.9689], { city: matsumoto }),
      // 15 km out, but with the others it belongs to the city.
      idea("Hot spring", [36.12, 138.05], { city: matsumoto }),
    ];
    expect(names([...village, ...cluster])).toEqual({
      "Ogimachi viewpoint": "Shirakawa-go",
      "Shirakawa-go": "Shirakawa-go",
      "Matsumoto Castle": "Matsumoto",
      "Hot spring": "Matsumoto",
    });
  });

  test("an Idea without a location or a pin has no area", () => {
    expect(names([idea("Try a hot spring", [null, null]), eel])).toEqual({
      "Try a hot spring": undefined,
      "Eat eel": "Osaka",
    });
  });

  test("what an area is to the route", () => {
    const short = { id: "s1", destination: destination("osaka", 50) };
    const stops = [short, { id: "s2", destination: destination("hiroshima", 50) }];
    const place = (i: NearIdea, on = stops) => areaOnRoute(tripAreas([i], []).get(i.id)!, on);
    expect(place(castle)).toEqual({ kind: "in", stopId: "s1" });
    expect(place(deer)).toMatchObject({ kind: "near", stopId: "s1" });
    expect(place(white)).toEqual({ kind: "onTheWay", fromStopId: "s1", toStopId: "s2" });
    expect(place(idea("Skytree", [35.71, 139.81]))).toMatchObject({
      kind: "alone",
      nearest: { stopId: "s1" },
    });
    expect(place(castle, [])).toEqual({ kind: "alone", nearest: null });
  });
});

describe("Day Trips and Stopovers", () => {
  const onomichi = { id: "onomichi", name: "Onomichi", reachKm: 130, lat: 34.409, lng: 133.205 };
  const all = [osaka, kyoto, onomichi];
  const stop = (id: string, arriveDate: string, departDate: string) => ({
    id: `s-${id}`,
    destinationId: id,
    arriveDate,
    departDate,
  });
  const segment = (from: [number, number] | null, to: [number, number] | null) => ({
    departDate: "2027-04-05",
    arriveDate: "2027-04-05",
    fromLat: from?.[0] ?? null,
    fromLng: from?.[1] ?? null,
    toLat: to?.[0] ?? null,
    toLng: to?.[1] ?? null,
  });
  /** One Stop until 5 April, another from then on; the Visits are on `date`, in order. */
  const outings = (
    [from, to]: [string, string],
    ideas: NearIdea[],
    { date = "2027-04-05", segments = [] as ReturnType<typeof segment>[], status = "planned" } = {},
  ) => {
    const result = tripOutings({
      stops: [stop(from, "2027-04-01", "2027-04-05"), stop(to, "2027-04-05", "2027-04-09")],
      legs: [{ id: "leg", fromStopId: `s-${from}`, toStopId: `s-${to}`, segments }],
      destinations: all,
      visits: ideas.map((i, position) => ({ ...i, entryId: `e-${i.id}`, date, position, status })),
      areas: tripAreas(ideas, all),
    });
    const text = (list: { kind: "dayTrip" | "stopover"; area: Area }[] | undefined) =>
      (list ?? []).map(outingText);
    return {
      day: text(result.byDate.get(date)),
      leg: (result.byLeg.get("leg") ?? []).map((s) => `Stopover · ${s.name}`),
    };
  };

  test("Visits outside the city make a Day Trip, each area once", () => {
    const date = "2027-04-03";
    expect(outings(["osaka", "kyoto"], [castle, deer, todaiji, eel], { date })).toEqual({
      day: ["Day trip · Nara"],
      leg: [],
    });
    expect(outings(["osaka", "kyoto"], [castle, eel], { date }).day).toEqual([]);
    expect(outings(["osaka", "kyoto"], [deer], { date, status: "skipped" }).day).toEqual([]);
  });

  test("on a Travel Day they are Stopovers of the Leg, in the order of the Visits, whichever way they lie", () => {
    const both = ["Stopover · Atomic Bomb Dome", "Stopover · Himeji Castle"];
    // Hiroshima is west of Onomichi, Kyoto east.
    expect(outings(["onomichi", "kyoto"], [dome, white, inari])).toEqual({ day: both, leg: both });
  });

  test("the airport or station you travel by is no Stopover, unless more is visited there", () => {
    const airport = idea("Kansai International Airport", [34.434, 135.244]);
    const lounge = idea("Sky View observation deck", [34.44, 135.25]);
    const route: [string, string] = ["kyoto", "osaka"];
    expect(outings(route, [airport]).day).toEqual([]);
    expect(outings(route, [lounge]).day).toEqual(["Stopover · Sky View observation deck"]);
    // The Leg arrives there.
    expect(outings(route, [lounge], { segments: [segment(null, [34.434, 135.244])] }).day).toEqual([]);
    const outlet = idea("Rinku outlets", [34.407, 135.3]);
    expect(outings(route, [airport, outlet]).day).toEqual(["Stopover · Kansai International Airport"]);
  });

  test("where you change trains on the way can be a Stopover", () => {
    const segments = [segment([34.4, 133.2], [34.398, 132.475]), segment([34.398, 132.475], [34.99, 135.76])];
    expect(outings(["onomichi", "kyoto"], [dome], { segments }).leg).toEqual(["Stopover · Atomic Bomb Dome"]);
  });
});
