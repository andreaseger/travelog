import {
  hasOtherScript,
  kmBetween,
  languageAt,
  sameIdea,
  suggestionCategory,
  suggestionTypes,
} from "@travelog/domain/rules";
import {
  type GuideListing,
  type GuideProvider,
  IntegrationError,
  type LatLng,
  type PlaceDetails,
  type PlaceProvider,
} from "../integrations/types.ts";
import { GUIDE_REF, guideUrl } from "../integrations/wikitext.ts";
import type { Ctx } from "./core.ts";
import type { KeptGuides } from "./guide-cache.ts";
import { listIdeas } from "./ideas.ts";
import { cityAt } from "./nearness.ts";
import { getDestination } from "./route.ts";
import { loadRoute } from "./trips.ts";

// Suggested Ideas for a Destination, from the travel guide (ADR 0005). A suggestion is a place like any
// other: it has a ref ("wikivoyage:Tokyo/Asakusa#see/Senso-ji"), POST /ideas/from-place makes an Idea of
// it, and what the guide says about it is then kept with the other places and shown with its credit.

/** A request is answered within this, also when the guide takes longer; proxies and phones give up. */
const PATIENCE_MS = 6000;

/** A listing's name where this language is spoken; null when it has none of its own. */
const localNameIn = (listing: GuideListing, language: string | null): string | null => {
  if (!language || language.toLowerCase().startsWith("en")) return null;
  const local = listing.localName ?? (hasOtherScript(language) ? null : listing.otherName);
  return local === listing.name ? null : local;
};

/** Lets the place lookups answer for the guide's refs too. */
export function withGuidePlaces(places: PlaceProvider, guides: KeptGuides): PlaceProvider {
  const owns = (ref: string) => ref.startsWith(GUIDE_REF);
  const details = async (ref: string, language = "en"): Promise<PlaceDetails> => {
    const listing = await guides.listing(ref);
    if (!listing) throw new IntegrationError("Wikivoyage doesn't list this place any more", 502, 404);
    const types = suggestionTypes(listing.kind, listing.name, listing.section);
    return {
      ref,
      name: localNameIn(listing, language) ?? listing.name,
      location: listing.location,
      types,
      primaryType: types[0] ?? null,
      address: listing.address,
      googleMapsUri: null,
      openingHours: listing.hours ? { weekdayDescriptions: [listing.hours], periods: [] } : null,
      utcOffsetMinutes: null,
      website: listing.website,
      phone: listing.phone,
      guide: {
        url: guideUrl(listing.page, listing.name),
        description: listing.description,
        directions: listing.directions,
        price: listing.price,
      },
    };
  };
  return {
    ...places,
    owns: (ref) => owns(ref) || places.owns(ref),
    details: (ref, options) => (owns(ref) ? details(ref, options?.language) : places.details(ref, options)),
    basics: (ref, options) => (owns(ref) ? details(ref, options?.language) : places.basics(ref, options)),
    coordinates: async (ref, options) =>
      owns(ref) ? (await details(ref)).location : places.coordinates(ref, options),
  };
}

/** What the guide lists in a Destination, or null while it is still being asked. */
export async function suggestions(
  ctx: Ctx,
  guides: GuideProvider | null,
  tripId: string,
  destinationId: string,
  /** A page chosen from `others`. */
  page?: string,
) {
  const destination = getDestination(ctx.db, tripId, destinationId);
  if (!guides) throw new IntegrationError("Suggestions are off: set OPEN_DATA=1", 503);
  const { lat, lng, name } = destination;
  const near: LatLng | null = lat !== null && lng !== null ? { lat, lng } : null;
  const answer = await within(PATIENCE_MS, async () => {
    const found = page ? { title: page, others: [] } : await guides.find(name, near);
    return { others: found.others, guide: found.title === null ? null : await guides.page(found.title) };
  });
  if (!answer) return null;
  const { guide, others } = answer;
  if (!guide) return { page: null, others, lang: null, suggestions: [] };

  const ideas = listIdeas(ctx, tripId);
  const { destinations } = loadRoute(ctx.db, tripId);
  const lang = languageAt(
    { destinationId, lat: null, lng: null, city: near && cityAt({ lat, lng }) },
    destinations,
  );
  /** Districts come in the order of how far away they are: how far most of their places are. */
  const districtKm = new Map<string, number>();
  for (const [title, listings] of Map.groupBy(guide.listings, (l) => l.page)) {
    const away = listings.flatMap((l) => kmBetween(near, l.location) ?? []).sort((a, b) => a - b);
    districtKm.set(title, title === guide.title ? -1 : (away[Math.floor(away.length / 2)] ?? Infinity));
  }
  return {
    page: { title: guide.title, url: guide.url },
    others,
    lang,
    suggestions: guide.listings
      .toSorted((a, b) => districtKm.get(a.page)! - districtKm.get(b.page)!)
      .map(({ page, otherName: _o, location, ...listing }) => {
        const localName = localNameIn({ page, otherName: _o, location, ...listing }, lang);
        const at = { lat: location?.lat ?? null, lng: location?.lng ?? null };
        const km = kmBetween(near, at);
        return {
          ...listing,
          ...at,
          localName,
          category: suggestionCategory(suggestionTypes(listing.kind, listing.name, listing.section)),
          /** The part of a big city it is in: "Asakusa". */
          district: page === guide.title ? null : page.slice(page.lastIndexOf("/") + 1),
          url: guideUrl(page, listing.name),
          /** From the Destination's centre. */
          km: km === null ? null : Math.round(km * 10) / 10,
          /** The Idea of the Trip that is this place already. */
          ideaId:
            sameIdea({ ...at, name: listing.name, localName, placeRef: listing.ref }, ideas)?.id ?? null,
        };
      }),
  };
}

/** What comes of it, or null when that takes longer; then it goes on, and the next request finds it. */
function within<T>(ms: number, work: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const patience = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work(), patience]).finally(() => clearTimeout(timer));
}
