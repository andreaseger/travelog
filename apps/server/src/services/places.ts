import { guessCategory, languageAt } from "@travelog/domain/rules";
import { resolveMapsLink } from "../integrations/maps-link.ts";
import {
  type Integrations,
  IntegrationError,
  type LatLng,
  type PlaceProvider,
  type SearchOptions,
} from "../integrations/types.ts";
import { type Ctx, DomainError } from "./core.ts";
import { type IdeaValues, insertIdea } from "./idea-rows.ts";
import type { IdeaFromPlace, In, SpotFromPlace } from "./inputs.ts";
import { cityAt } from "./nearness.ts";
import { getDestination } from "./route.ts";
import { createSpot } from "./spots.ts";
import { loadRoute } from "./trips.ts";

// Ideas from places: an Idea keeps the place ref ("osm:N…", "google:ChIJ…") and coordinates, and
// its name is the user's to change. What the source says about the place (address, opening hours,
// website) stays in the place cache (ADR 0005), served by GET /api/places/:ref.

export const placesOff = () =>
  new IntegrationError("Place search is off: set OPEN_DATA=1 or GOOGLE_SERVER_API_KEY", 503);

export function requirePlaces(places: PlaceProvider | null): PlaceProvider {
  if (!places) throw placesOff();
  return places;
}

/** Checks that a ref belongs to a configured provider ("google:…", "osm:…"). */
export function checkRef(places: PlaceProvider, ref: string) {
  if (!places.owns(ref) || ref.endsWith(":")) {
    throw new DomainError("invalid", `No place source knows the ref "${ref}"`);
  }
}

/**
 * Creates an Idea on a Trip from a place ref or a pasted map link. A link with only a pin (or no key
 * configured) still makes an Idea at that spot. It is kept with a Destination only when asked to.
 */
export async function createIdeaFromPlace(
  ctx: Ctx,
  integrations: Integrations,
  tripId: string,
  input: In<typeof IdeaFromPlace>,
  options?: SearchOptions,
) {
  if (input.destinationId) getDestination(ctx.db, tripId, input.destinationId);
  const { destinations } = loadRoute(ctx.db, tripId);
  const values = await valuesFromPlace(integrations, destinations, input, options);
  return ctx.db.transaction((tx) => insertIdea(tx, ctx, tripId, values));
}

/** The same for All Ideas, without a Trip. */
export async function createSpotFromPlace(
  ctx: Ctx,
  integrations: Integrations,
  input: In<typeof SpotFromPlace>,
  options?: SearchOptions,
) {
  return createSpot(ctx, await valuesFromPlace(integrations, [], input, options));
}

async function valuesFromPlace(
  integrations: Integrations,
  destinations: Parameters<typeof languageAt>[1],
  input: In<typeof IdeaFromPlace>,
  options?: SearchOptions,
): Promise<IdeaValues> {
  const { places } = integrations;
  const { ref: givenRef, url, session, ...fields } = input;

  let ref = givenRef;
  let pin: LatLng | undefined;
  let linkName: string | undefined;
  if (url) {
    const target = places
      ? await places.resolveLink(url, options)
      : await resolveMapsLink(url, integrations.fetch);
    if (!target) throw new DomainError("invalid", "No place or location found in this link");
    ref = target.ref;
    pin = target.location;
    linkName = target.name;
  }
  const links = url ? [url, ...(fields.links ?? []).filter((l) => l !== url)] : fields.links;

  let values: IdeaValues;
  // A link may name a Google place while Google is off: then only its pin counts.
  if (ref && places && (places.owns(ref) || !pin)) {
    checkRef(places, ref);
    const place = await places.basics(ref, { session });
    const location = place.location ?? pin ?? null;
    const at = {
      destinationId: input.destinationId ?? null,
      lat: location?.lat ?? null,
      lng: location?.lng ?? null,
    };
    const lang = languageAt({ ...at, city: cityAt(at) }, destinations)?.toLowerCase();
    const local = lang && !lang.startsWith("en") ? (await places.basics(ref, { language: lang })).name : null;
    values = {
      ...fields,
      name: fields.name ?? (place.name || linkName || "Place"),
      localName: fields.localName ?? (local && local !== place.name ? local : null),
      category: fields.category ?? guessCategory(place.primaryType, place.types),
      placeRef: place.ref,
      lat: location?.lat ?? null,
      lng: location?.lng ?? null,
      coordsFetchedAt: location ? new Date().toISOString() : null,
      links,
    };
  } else if (ref && !pin) {
    throw placesOff();
  } else if (pin) {
    // A link without a place provider, or one that only marks a spot: an Idea at the pin. With a
    // place id from the link, the coordinates refresh picks it up once a key is configured.
    values = {
      ...fields,
      name: fields.name ?? linkName ?? "Pinned place",
      placeRef: ref ?? null,
      lat: pin.lat,
      lng: pin.lng,
      coordsFetchedAt: ref ? new Date().toISOString() : null,
      links,
    };
  } else if (linkName) {
    throw places ? new DomainError("invalid", `No place found for "${linkName}"`) : placesOff();
  } else {
    throw new DomainError("invalid", "No place or location found in this link");
  }

  return values;
}

// Stays from places: the name is the user's (picked from a suggestion, then theirs to change); the
// Stay keeps the place ref and coordinates, like an Idea.

/** Hotels and other lodging for a Stay at this Destination, biased to its coordinates. */
export function staySuggestions(
  ctx: Ctx,
  places: PlaceProvider | null,
  tripId: string,
  destinationId: string,
  query: { input: string; session: string },
) {
  const provider = requirePlaces(places);
  const destination = getDestination(ctx.db, tripId, destinationId);
  const near =
    destination.lat !== null && destination.lng !== null
      ? { lat: destination.lat, lng: destination.lng }
      : undefined;
  return provider.autocomplete(query.input, query.session, near, "lodging");
}

type StayPlaceFields = {
  placeRef?: string | null;
  lat?: number | null;
  lng?: number | null;
  /** The Autocomplete session the pick ends; not stored. */
  session?: string;
};

/**
 * A Stay's fields with coordinates for a new place ref: at most one lookup, which ends the
 * Autocomplete session. Without a provider, or when the lookup fails, the ref is
 * kept without coordinates and the daily run fills them in. Dropping the ref drops the
 * coordinates that came with it. An unchanged ref costs nothing.
 */
export async function withStayPlace<T extends StayPlaceFields>(
  places: PlaceProvider | null,
  input: T,
  before: { placeRef: string | null } | null,
): Promise<Omit<T, "session"> & { coordsFetchedAt?: string | null }> {
  const { session, ...fields } = input;
  const ref = fields.placeRef;
  if (ref === undefined || ref === (before?.placeRef ?? null)) return fields;
  if (ref === null) return { lat: null, lng: null, ...fields, coordsFetchedAt: null };
  if (!places) return { ...fields, coordsFetchedAt: null };
  checkRef(places, ref);
  let location: LatLng | null = null;
  try {
    location = await places.coordinates(ref, { session });
  } catch (err) {
    console.error(`Coordinates of ${ref}: ${(err as Error).message}`);
  }
  if (!location) return { ...fields, coordsFetchedAt: null };
  return { ...fields, lat: location.lat, lng: location.lng, coordsFetchedAt: new Date().toISOString() };
}
