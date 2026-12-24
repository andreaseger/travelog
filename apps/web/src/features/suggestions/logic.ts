import { SUGGESTION_KIND, type SuggestionKind } from "@travelog/domain/rules";
import type { Idea } from "../../data/board.ts";
import type { Suggestion } from "../../data/suggestions.ts";

export const kindLabels: Record<SuggestionKind, string> = {
  see: "See",
  do: "Do",
  buy: "Buy",
  eat: "Eat",
  drink: "Drink",
  sleep: "Sleep",
};

/** The kinds there are, in the guide's order, each with how many. */
export function kindCounts(suggestions: readonly Suggestion[]) {
  const counts = Map.groupBy(suggestions, (s) => s.kind);
  return SUGGESTION_KIND.flatMap((kind) => {
    const count = counts.get(kind)?.length ?? 0;
    return count ? [{ kind, count }] : [];
  });
}

export type SuggestionGroup = { title: string | null; district: boolean; list: Suggestion[] };

/** A big city by district, the nearest first; any other by the guide's own headings. */
export function groupSuggestions(list: readonly Suggestion[], city: string): SuggestionGroup[] {
  const district = list.some((s) => s.district !== null);
  const groups = Map.groupBy(list, (s) => (district ? (s.district ?? city) : s.section));
  return [...groups].map(([title, group]) => ({ title, district, list: group }));
}

const plain = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Those with every word typed, in any script and without minding accents; names before mere mentions. */
export function searchSuggestions(list: readonly Suggestion[], typed: string): Suggestion[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  const has = (...texts: (string | null)[]) => {
    const text = plain(texts.filter(Boolean).join(" "));
    return words.every((word) => text.includes(word));
  };
  const [named, others] = [[] as Suggestion[], [] as Suggestion[]];
  for (const s of list) {
    if (has(s.name, s.localName)) named.push(s);
    else if (has(s.name, s.localName, s.district, s.section, s.description)) others.push(s);
  }
  return [...named, ...others];
}

/** The Idea a suggestion is already: added from here, or one the server recognised. */
export const ideaOf = (s: Suggestion, ideas: readonly Idea[]) =>
  ideas.find((idea) => idea.placeRef === s.ref || idea.id === s.ideaId);
