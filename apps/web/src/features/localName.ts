import { shownLocalName } from "@travelog/domain/rules";
import type { LocalName } from "../components/index.ts";
import type { Overview } from "../data/trip.ts";
import { languageOf, type Placed } from "./nearness.ts";

// Local names as the Trip shows them: only in the languages switched on in its settings, and not
// for a place that hides its own. What a local person is meant to read (Show driver, a copied
// address) takes `localName` itself instead.

type Named = { localName: string | null; localNameHidden: boolean };

const shown = (overview: Overview, place: Named, lang: string | null | undefined): LocalName | undefined => {
  const text = shownLocalName(place, lang, overview.trip.localNames);
  return text ? { text, lang: lang ?? "und" } : undefined;
};

export const destinationLocalName = (overview: Overview, d: Named & { lang: string | null }) =>
  shown(overview, d, d.lang);

/** A Stay has no local name of its own: `localName` is what its place's source calls it there. */
export const stayLocalName = (overview: Overview, localName: string | null, lang: string | null) =>
  shown(overview, { localName, localNameHidden: false }, lang);

export const ideaLocalName = (overview: Overview, idea: Named & Placed) =>
  shown(overview, idea, languageOf(overview, idea));

/** A suggested Idea's, which is no Idea yet; `lang` is spoken where it is. */
export const suggestionLocalName = (overview: Overview, localName: string | null, lang: string | null) =>
  shown(overview, { localName, localNameHidden: false }, lang);
