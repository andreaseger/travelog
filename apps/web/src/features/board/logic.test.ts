import { describe, expect, test } from "vite-plus/test";
import { filterCounts, filterIdeas, noFilter, searchIdeas, type BoardIdea } from "./logic.ts";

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
