import { describe, expect, test } from "bun:test";
import { ideaFinder, suggestionCategory, suggestionTypes } from "../../src/rules/index.ts";

const place = (name: string, more: object = {}) => ({
  name,
  localName: null as string | null,
  placeRef: null as string | null,
  destinationId: null as string | null,
  lat: 35.7148 as number | null,
  lng: 139.7967 as number | null,
  ...more,
});

const TOKYO = { id: "tokyo", lat: 35.68, lng: 139.77 };
/** The name of the Idea that a suggestion for Tokyo is, when the Trip has only this one. */
const isKnown = (suggestion: ReturnType<typeof place>, ...ideas: ReturnType<typeof place>[]) =>
  ideaFinder(ideas, TOKYO)({ ...suggestion, ref: suggestion.placeRef ?? "wikivoyage:Tokyo#see/X" }) ?? null;

describe("Whether a suggestion is an Idea already", () => {
  const found = place("Sensō-ji", { localName: "浅草寺", placeRef: "wikivoyage:Tokyo/Asakusa#see/Sensō-ji" });
  const nowhere = { lat: null, lng: null };

  test("by its ref, or by its name in either script close by", () => {
    for (const idea of [
      place("My temple", { placeRef: found.placeRef, ...nowhere }),
      place("Senso-ji Temple", { placeRef: "osm:W1" }),
      place("The big one in Asakusa", { localName: "浅草寺", lat: 35.7101 }),
      place("Sensoji", { ...nowhere, destinationId: "tokyo" }),
    ])
      expect(isKnown(found, place("Ueno Park"), idea)).toBe(idea);
    const [listed, idea] = [place("Sensō-ji", nowhere), place("Sensō-ji")];
    expect(isKnown(listed, idea)).toBe(idea);
  });

  test("not by a name alone: a chain has branches, and a museum its neighbour's name in it", () => {
    expect(isKnown(found, place("Sensō-ji", { lat: 35.65 }))).toBeNull();
    expect(isKnown(place("Osaka Castle Museum"), place("Osaka Castle"))).toBeNull();
    // Nothing but words that don't count is no name.
    expect(isKnown(place("Temple"), place("The Shrine"))).toBeNull();
  });

  test("without a spot only in the same city, and not another district's branch", () => {
    const park = place("People's Park", { localName: "人民公园", ...nowhere });
    expect(isKnown(park, place("People's Park", { lat: 31.23, lng: 121.47 }))).toBeNull();
    expect(isKnown(park, place("People's Park", { ...nowhere, destinationId: "shanghai" }))).toBeNull();
    const branch = (district: string, kind = "eat") =>
      place("Torikizoku", {
        ...nowhere,
        destinationId: "tokyo",
        placeRef: `wikivoyage:Tokyo/${district}#${kind}/Torikizoku`,
      });
    expect(isKnown(branch("Ueno"), branch("Shibuya"))).toBeNull();
    expect(isKnown(branch("Ueno"), branch("Ueno", "drink"))).not.toBeNull();
    const cityPage = { ...branch("Ueno"), placeRef: "wikivoyage:Tokyo#eat/Torikizoku" };
    expect(isKnown(branch("Ueno"), cityPage)).toBe(cityPage);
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
