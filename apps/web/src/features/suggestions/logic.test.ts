import { describe, expect, it } from "vite-plus/test";
import type { Suggestion } from "../../data/suggestions.ts";
import { groupSuggestions, searchSuggestions } from "./logic.ts";

const suggestion = (name: string, more: Partial<Suggestion> = {}) =>
  ({ name, localName: null, section: null, district: null, description: null, ...more }) as Suggestion;

describe("suggested Ideas", () => {
  it("are found by words in any order, without minding accents, names first", () => {
    const list = [
      suggestion("Kappabashi", { description: "Kitchen street near Sensō-ji temple" }),
      suggestion("Sensō-ji", { localName: "浅草寺", district: "Asakusa" }),
    ];
    const names = (typed: string) => searchSuggestions(list, typed).map((s) => s.name);
    expect(names("senso")).toEqual(["Sensō-ji", "Kappabashi"]);
    expect(names("asakusa senso")).toEqual(["Sensō-ji"]);
    expect(names("浅草")).toEqual(["Sensō-ji"]);
    expect(names("castle")).toEqual([]);
  });

  it("stand by district in a big city, else by the guide's headings", () => {
    const titles = (list: Suggestion[]) =>
      groupSuggestions(list, "Tokyo").map((g) => [g.title, g.list.length]);
    const museum = suggestion("A", { section: "Museums" });
    expect(titles([museum, suggestion("B"), museum])).toEqual([
      ["Museums", 2],
      [null, 1],
    ]);
    expect(titles([museum, suggestion("C", { section: "Museums", district: "Ueno" })])).toEqual([
      ["Tokyo", 1],
      ["Ueno", 1],
    ]);
  });
});
