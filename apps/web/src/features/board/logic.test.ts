import { describe, expect, test } from "vite-plus/test";
import {
  boardDays,
  dayTripsKept,
  destinationLosses,
  filterCounts,
  filterIdeas,
  noFilter,
  searchIdeas,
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

describe("searchIdeas", () => {
  test("search ignores case and accents and matches the local name", () => {
    expect(ids(searchIdeas(ideas, "SENSO"))).toEqual(["senso"]);
    expect(ids(searchIdeas(ideas, "浅草"))).toEqual(["senso"]);
    expect(ids(searchIdeas(ideas, "try monja"))).toEqual(["monja"]);
  });
});

describe("filterIdeas", () => {
  test("choices in one group add up, groups narrow each other", () => {
    const mustTemplesOrMuseums = filterIdeas(ideas, {
      ...noFilter,
      categories: ["temple", "museum"],
      priorities: ["must"],
    });
    expect(ids(mustTemplesOrMuseums)).toEqual(["senso", "team"]);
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
    expect(counts.noPlace).toBe(0);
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
    dayTrips: [],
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

  test("a Destination with its own Stop is also planned on the days marked as a Day Trip", () => {
    const marked = { ...overview, dayTrips: [{ date: "2027-04-10", destinationId: "kyoto" }] };
    expect(numbers(boardDays(marked, "kyoto"))).toEqual([
      [10, 3],
      [12, 4],
      [13, 4],
    ]);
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
