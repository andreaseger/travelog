import type { IdeaCategory } from "../schema/index.ts";
import { guessCategory } from "./categories.ts";
import { isInCity, kmBetween, type Located, positionOf } from "./nearness.ts";
import { fold } from "./text.ts";

// Suggested Ideas come from a travel guide (Wikivoyage). These rules say what kind of Idea one makes,
// and which Idea of the Trip it is already, perhaps found by searching and so under another ref.

/** The parts of a guide with places in them, in its own order. */
export const SUGGESTION_KIND = ["see", "do", "buy", "eat", "drink", "sleep"] as const;
export type SuggestionKind = (typeof SUGGESTION_KIND)[number];

/** What a guide's words say about a place, as the place types categories are guessed from. */
const WORDS: [RegExp, string][] = [
  [/\b(museums?|galler(y|ies)|exhibitions?)\b/, "museum"],
  [
    /\b(temples?|shrines?|pagodas?|mosques?|church(es)?|cathedral|monaster(y|ies)|synagogue|basilica|jinja|jingu|taisha)\b|\w-(ji|dera)\b/,
    "place_of_worship",
  ],
  [/\b(parks?|gardens?)\b/, "park"],
  [/\bbeach(es)?\b/, "beach"],
  [/\b(hik(e|es|ing)|trek(s|king)?|trails?|mountains?|mount)\b/, "hiking_area"],
  [/\b(viewpoints?|lookout|observatory|observation|tower)\b/, "observation_deck"],
];
const CAFE = /\b(caf[eé]s?|coffee|tea ?houses?|tea|bakery|patisserie)\b/;

export function suggestionTypes(kind: SuggestionKind, name: string, section: string | null): string[] {
  const said = [name, section ?? ""].map((text) =>
    text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase(),
  );
  if (kind === "eat" || kind === "drink")
    return [said.some((text) => CAFE.test(text)) ? "cafe" : kind === "eat" ? "restaurant" : "bar"];
  if (kind === "sleep") return ["lodging"];
  if (kind === "buy") return ["market"];
  // Its own name says more than the heading it stands under.
  for (const text of said) for (const [words, type] of WORDS) if (words.test(text)) return [type];
  return [];
}

export const suggestionCategory = (types: readonly string[]): IdeaCategory => guessCategory(null, types);

/** Two finds of one place are this close: sources put a large one's pin at its gate or in its middle. */
const SAME_KM = 1;

type Known = Located & {
  name: string;
  localName: string | null;
  placeRef: string | null;
  destinationId: string | null;
};
type Place = Omit<Known, "placeRef" | "destinationId"> & { ref: string };

/** "Sensō-ji", "Senso-ji Temple" and "The Sensoji" are one name. */
const plain = (name: string) => fold(name.replace(/\b(the|temple|shrine)\b/gi, "")).replaceAll(" ", "");
const namesOf = (at: { name: string; localName: string | null }) =>
  new Set([at.name, at.localName ?? ""].map(plain).filter(Boolean));

/** The district page of the guide that a ref is from; null when it is from the city's page or another source. */
function districtOf(ref: string | null) {
  const page = ref?.startsWith("wikivoyage:") ? ref.split("#")[0]! : "";
  return page.includes("/") ? page : null;
}

/**
 * Finds the Idea of the Trip that a place suggested for `destination` is already: the one with its ref, or
 * with its name in either script close by. When one of them has no spot, an Idea in the same city will do,
 * unless the guide lists the two in different districts: those are branches of a chain.
 */
export function ideaFinder<T extends Known>(ideas: readonly T[], destination: Located & { id: string }) {
  const byRef = new Map(ideas.map((idea) => [idea.placeRef, idea]));
  const byName = new Map<string, T[]>();
  for (const idea of ideas)
    for (const name of namesOf(idea)) byName.set(name, [...(byName.get(name) ?? []), idea]);

  const isSame = (place: Place, idea: T) => {
    if (positionOf(place) && positionOf(idea)) return kmBetween(place, idea)! <= SAME_KM;
    const [own, other] = [districtOf(place.ref), districtOf(idea.placeRef)];
    return isInCity(idea, destination) && (!own || !other || own === other);
  };
  return (place: Place): T | undefined =>
    byRef.get(place.ref) ??
    [...namesOf(place)].flatMap((name) => byName.get(name) ?? []).find((idea) => isSame(place, idea));
}
