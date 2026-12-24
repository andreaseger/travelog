import { describe, expect, test } from "bun:test";
import { sameIdea, suggestionCategory, suggestionTypes } from "../../src/rules/index.ts";

const place = (name: string, more: object = {}) => ({
  name,
  localName: null as string | null,
  placeRef: null as string | null,
  lat: 35.7148 as number | null,
  lng: 139.7967 as number | null,
  ...more,
});

describe("Whether a suggestion is an Idea already", () => {
  const found = place("Sensō-ji", { localName: "浅草寺", placeRef: "wikivoyage:Tokyo/Asakusa#see/Sensō-ji" });

  test("by its ref, or by its name in either script close by", () => {
    for (const idea of [
      place("My temple", { placeRef: found.placeRef, lat: null, lng: null }),
      place("Senso-ji Temple", { placeRef: "osm:W1" }),
      place("The big one in Asakusa", { localName: "浅草寺", lat: 35.7101 }),
      place("Sensoji", { lat: null, lng: null }),
    ])
      expect(sameIdea(found, [place("Ueno Park"), idea])).toBe(idea);
  });

  test("not by a name alone: a chain has branches, and a museum its neighbour's name in it", () => {
    expect(sameIdea(found, [place("Sensō-ji", { lat: 35.65 })])).toBeUndefined();
    expect(sameIdea(place("Osaka Castle Museum"), [place("Osaka Castle")])).toBeUndefined();
    // Nothing but words that don't count is no name.
    expect(sameIdea(place("Temple"), [place("The Shrine")])).toBeUndefined();
  });
});

test("The category follows from the kind, the name and then the heading", () => {
  const category = (...of: Parameters<typeof suggestionTypes>) => suggestionCategory(suggestionTypes(...of));
  expect(category("see", "Shaanxi History Museum", "Temples")).toBe("museum");
  expect(category("see", "Tōdai-ji", null)).toBe("temple");
  expect(category("see", "Kuan Ti", "Greater Hanoi · Temples")).toBe("temple");
  expect(category("see", "Bell Tower", null)).toBe("viewpoint");
  expect(category("see", "Old Town", null)).toBe("activity");
  expect(category("eat", "Café Paulista", "Mid-range")).toBe("cafe");
  expect(category("eat", "Museum Kitchen", null)).toBe("food");
  expect(category("drink", "The Tearoom", "Bars")).toBe("bar");
  expect(category("buy", "Muslim Market", null)).toBe("shopping");
  expect(category("sleep", "Garden Hotel", null)).toBe("stay");
});
