import { describe, expect, test } from "vite-plus/test";
import {
  boardDays,
  dayTripsKept,
  destinationLosses,
  filterCounts,
  filterIdeas,
  googleMapsUrl,
  noFilter,
  type BoardIdea,
  type BoardOverview,
} from "./logic.ts";

const idea = (over: Partial<BoardIdea> & Pick<BoardIdea, "id" | "name">): BoardIdea => ({
  localName: null,
  notes: "",
  category: "temple",
  priority: "want",
  lat: 35.7,
  lng: 139.8,
  placeRef: null,
  visits: [],
  ...over,
});

const ideas = [
  idea({
    id: "senso",
    name: "Sensō-ji",
    localName: "浅草寺",
    priority: "must",
    visits: [{ date: "2027-05-03" }],
  }),
  idea({ id: "meiji", name: "Meiji Jingu" }),
  idea({ id: "team", name: "teamLab Planets", category: "museum", priority: "must" }),
  idea({ id: "monja", name: "Try monjayaki", category: "food", priority: "maybe", lat: null, lng: null }),
];
const ids = (list: BoardIdea[]) => list.map((i) => i.id);

describe("filterIdeas", () => {
  test("search ignores case and accents and matches the local name", () => {
    expect(ids(filterIdeas(ideas, { ...noFilter, query: "SENSO" }))).toEqual(["senso"]);
    expect(ids(filterIdeas(ideas, { ...noFilter, query: "浅草" }))).toEqual(["senso"]);
    expect(ids(filterIdeas(ideas, { ...noFilter, query: "try monja" }))).toEqual(["monja"]);
  });

  test("choices in one group add up, groups narrow each other", () => {
    const mustTemplesOrMuseums = filterIdeas(ideas, {
      ...noFilter,
      categories: ["temple", "museum"],
      priorities: ["must"],
    });
    expect(ids(mustTemplesOrMuseums)).toEqual(["senso", "team"]);
    expect(ids(filterIdeas(ideas, { ...noFilter, unscheduled: true, priorities: ["must"] }))).toEqual([
      "team",
    ]);
    expect(ids(filterIdeas(ideas, { ...noFilter, noPlace: true }))).toEqual(["monja"]);
  });
});

describe("filterCounts", () => {
  test("each chip counts what it would show next to the other active filters", () => {
    const counts = filterCounts(ideas, { ...noFilter, priorities: ["must"] });
    // Within must-do Ideas: one temple, one museum, no food.
    expect(counts.categories).toEqual({ temple: 1, museum: 1 });
    // The priority group ignores its own choice, so Want still shows how many there are.
    expect(counts.priorities).toEqual({ must: 2, want: 1, maybe: 1 });
    expect(counts.unscheduled).toBe(1);
    expect(counts.noPlace).toBe(0);
  });
});

describe("googleMapsUrl", () => {
  test("uses the coordinates, and the Google place id when there is one", () => {
    expect(googleMapsUrl({ name: "Senso-ji", lat: 35.7148, lng: 139.7967, placeRef: null })).toBe(
      "https://www.google.com/maps/search/?api=1&query=35.7148%2C139.7967",
    );
    expect(googleMapsUrl({ name: "Senso-ji", lat: 35.7148, lng: 139.7967, placeRef: "google:ChIJ8T1" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=35.7148%2C139.7967&query_place_id=ChIJ8T1",
    );
    // Only a place id: the name is the query.
    expect(googleMapsUrl({ name: "Senso-ji", lat: null, lng: null, placeRef: "ChIJ8T1" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=Senso-ji&query_place_id=ChIJ8T1",
    );
  });

  test("has no link for an Idea without a place, or with another provider's reference", () => {
    expect(googleMapsUrl({ name: "Try sannakji", lat: null, lng: null, placeRef: null })).toBeNull();
    expect(googleMapsUrl({ name: "Park", lat: null, lng: null, placeRef: "osm:node/123" })).toBeNull();
  });
});

describe("boardDays", () => {
  const overview: BoardOverview = {
    destinations: [
      { id: "osaka", baseDestinationId: null },
      { id: "nara", baseDestinationId: "osaka" },
      { id: "himeji", baseDestinationId: null },
      { id: "kyoto", baseDestinationId: null },
    ],
    stops: [
      { id: "s-osaka", number: 3, destinationId: "osaka" },
      { id: "s-kyoto", number: 4, destinationId: "kyoto" },
    ],
    legs: [{ selected: { segments: [{ departDate: "2027-04-12", stopoverDestinationId: "himeji" }] } }],
    days: [
      { date: "2027-04-10", dayNumber: 10, stopIds: ["s-osaka"], isTravelDay: false },
      { date: "2027-04-11", dayNumber: 11, stopIds: ["s-osaka"], isTravelDay: false },
      { date: "2027-04-12", dayNumber: 12, stopIds: ["s-osaka", "s-kyoto"], isTravelDay: true },
      { date: "2027-04-13", dayNumber: 13, stopIds: ["s-kyoto"], isTravelDay: false },
    ],
  };
  const numbers = (days: ReturnType<typeof boardDays>) => days.map((d) => [d.dayNumber, d.stop]);

  test("a Stop's days include its Travel Days, in the Stop's own colour", () => {
    expect(numbers(boardDays(overview, "osaka"))).toEqual([
      [10, 3],
      [11, 3],
      [12, 3],
    ]);
    expect(numbers(boardDays(overview, "kyoto"))).toEqual([
      [12, 4],
      [13, 4],
    ]);
  });

  test("a Day Trip is planned on its base's days, a Stopover on its Travel Day", () => {
    expect(numbers(boardDays(overview, "nara"))).toEqual(numbers(boardDays(overview, "osaka")));
    expect(numbers(boardDays(overview, "himeji"))).toEqual([[12, 4]]);
  });
});

describe("deleting a Destination", () => {
  const planned = { visits: [{ date: "2027-04-10" }] };
  const unplanned = { visits: [] };

  test("names what goes, leaving out what it doesn't have", () => {
    expect(destinationLosses([planned, planned, unplanned, unplanned], false)).toBe(
      "Its 4 Ideas go too, 2 of them planned on days.",
    );
    expect(destinationLosses([planned, unplanned], false)).toBe(
      "Its 2 Ideas go too, 1 of them planned on a day.",
    );
    expect(destinationLosses([unplanned, unplanned], false)).toBe("Its 2 Ideas go too.");
    expect(destinationLosses([planned, planned], false)).toBe(
      "Its 2 Ideas go too, all of them planned on days.",
    );
    expect(destinationLosses([planned], false)).toBe("Its 1 Idea goes too, and it is planned on a day.");
    expect(destinationLosses([unplanned], true)).toBe("Its notes and 1 Idea go too.");
    expect(destinationLosses([], true)).toBe("Its notes go too.");
    expect(destinationLosses([], false)).toBeNull();
  });

  test("Day Trips based there are kept", () => {
    expect(dayTripsKept([])).toBeNull();
    expect(dayTripsKept(["Nara"])).toBe("Nara, a Day Trip from here, stays and becomes standalone.");
    expect(dayTripsKept(["Nara", "Uji"])).toBe(
      "The Day Trips from here (Nara, Uji) stay and become standalone.",
    );
  });
});
