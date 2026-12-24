import type { IdeaCategory } from "../schema/index.ts";
import { guessCategory } from "./categories.ts";
import { kmBetween, type Located } from "./nearness.ts";
import { fold } from "./text.ts";

// Suggested Ideas come from a travel guide (Wikivoyage). These rules say what kind of Idea one makes,
// and whether the Trip has it already, perhaps found by searching and so under another ref.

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

type Known = Located & { name: string; localName: string | null; placeRef: string | null };

/** "Sensō-ji", "Senso-ji Temple" and "The Sensoji" are one name. */
const plain = (name: string) => fold(name.replace(/\b(the|temple|shrine)\b/gi, "")).replaceAll(" ", "");

/** The Idea of the Trip that is this place: the same ref, or the same name in either script close by. */
export function sameIdea<T extends Known>(place: Known, ideas: readonly T[]): T | undefined {
  const names = (at: Known) => [at.name, at.localName ?? ""].map(plain).filter(Boolean);
  const own = new Set(names(place));
  return (
    ideas.find((idea) => idea.placeRef !== null && idea.placeRef === place.placeRef) ??
    ideas.find((idea) => {
      const km = kmBetween(place, idea);
      return (km === null || km <= SAME_KM) && names(idea).some((name) => own.has(name));
    })
  );
}
