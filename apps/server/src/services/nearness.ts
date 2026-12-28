import { schema } from "@travelog/domain/db";
import {
  type Area,
  givenStopovers,
  isOnTheWay,
  isWithinReach,
  legFlies,
  legModes,
  type NearIdea,
  positionOf,
  selectedSegmentsByLeg,
  tripAreas,
  tripOutings,
} from "@travelog/domain/rules";
import { eq, notInArray } from "drizzle-orm";
import { loadCities } from "./cities.ts";
import type { Q } from "./core.ts";
import { type Idea, nearId, type Spot, shownOn } from "./idea-rows.ts";
import type { Route } from "./trips.ts";

// What the nearness rules (packages/domain, ADR 0006) need from the server: the Ideas of a Trip,
// each with the listed city it goes by. The web app gets the same cities with its Ideas, so both
// name an area alike, and neither asks an outside service.

let citiesPath = new URL("../../data/cities.json", import.meta.url).pathname;
let broken = false;

/** Which list names the areas (CITIES_PATH). */
export function setCityList(path: string) {
  citiesPath = path;
  broken = false;
}

/** The listed city a place goes by, or null far from all of them or without the list. */
export function cityAt(at: { lat: number | null; lng: number | null }) {
  const spot = positionOf(at);
  if (!spot || broken) return null;
  try {
    const cities = loadCities(citiesPath);
    const city = cities.near(spot.lat, spot.lng);
    return (
      city && {
        name: city.name,
        lat: city.lat,
        lng: city.lng,
        /** What its local names are written in, for a place far from every Destination. */
        lang: cities.languageOf(city.countryCode),
      }
    );
  } catch (err) {
    broken = true;
    console.error(`Areas have no city names: ${citiesPath} didn't load`, err);
    return null;
  }
}

/** The country a place is in, by the listed city it goes by, or null far from all of them. */
export function countryAt({ lat, lng }: { lat: number; lng: number }) {
  try {
    return broken ? null : (loadCities(citiesPath).near(lat, lng)?.countryCode ?? null);
  } catch {
    return null;
  }
}

/** What a country writes its local names in, or null when it has no one main language. */
export function countryLanguage(countryCode: string): string | null {
  try {
    return broken ? null : loadCities(citiesPath).languageOf(countryCode);
  } catch {
    return null;
  }
}

/** An Idea as a Trip without a row for it shows it. */
const asOnTrip = ({ notSameAs: _n, id: spotId, ...shared }: Spot, tripId: string): Idea => ({
  ...shared,
  id: nearId(spotId, tripId),
  tripId,
  spotId,
  destinationId: null,
  priority: "want",
  hiddenAt: null,
  ownNotes: null,
  ownDurationMin: null,
});

/**
 * The Ideas a Trip shows, by name (ADR 0010): its own, wherever they are, and those of everyone that
 * are near one of its Stops or on the way between two; with `everywhere` all there are. Hidden ones
 * are left out.
 */
export function tripIdeas(q: Q, route: Route, { everywhere = false } = {}): Idea[] {
  const tripId = route.trip.id;
  const own = q.select().from(schema.idea).where(shownOn(tripId)).all();
  const taken = q
    .select({ id: schema.tripIdea.spotId })
    .from(schema.tripIdea)
    .where(eq(schema.tripIdea.tripId, tripId));
  const stops = stopsNear(route);
  const isNear = (at: Spot) =>
    stops.some(({ destination, flies }, i) => {
      const next = stops[i + 1]?.destination;
      return (
        isWithinReach({ ...at, destinationId: null }, destination) ||
        (!!next && !flies && isOnTheWay(at, destination, next))
      );
    });
  const others = q
    .select()
    .from(schema.spot)
    .where(notInArray(schema.spot.id, taken))
    .all()
    .filter((spot) => everywhere || isNear(spot))
    .map((spot) => asOnTrip(spot, tripId));
  return [...own, ...others].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The area of every Idea the Trip shows. */
export function areasOf(q: Q, route: Route, scope?: { everywhere?: boolean }): Map<string, Area> {
  const ideas: NearIdea[] = tripIdeas(q, route, scope).map((idea) => ({ ...idea, city: cityAt(idea) }));
  return tripAreas(ideas, route.destinations);
}

/** The Stops with their Destinations, in route order; `flies` when the Leg to the next one does. */
export function stopsNear(route: Route) {
  return route.stops.map((stop, i) => {
    const next = route.stops[i + 1];
    const leg = route.legs.find((l) => l.fromStopId === stop.id && next && l.toStopId === next.id);
    const options = route.options
      .filter((o) => o.legId === leg?.id)
      .map((o) => ({ ...o, segments: route.segments.filter((s) => s.legOptionId === o.id) }));
    const { modes, tentative } = legModes(options, leg?.optionIds ?? []);
    return {
      id: stop.id,
      destination: route.destinations.find((d) => d.id === stop.destinationId)!,
      flies: legFlies({ modes, modesTentative: tentative }),
    };
  });
}

/** The Trip's Day Trips and Stopovers, by date and by Leg, from its Visits and what is set on the Legs. */
export function outingsOf(q: Q, route: Route, areas = areasOf(q, route)) {
  const visits = q
    .select({
      entryId: schema.planEntry.id,
      date: schema.planEntry.date,
      position: schema.planEntry.position,
      status: schema.planEntry.status,
      id: schema.idea.id,
      name: schema.idea.name,
      destinationId: schema.idea.destinationId,
      lat: schema.idea.lat,
      lng: schema.idea.lng,
    })
    .from(schema.planEntry)
    .innerJoin(schema.idea, eq(schema.idea.id, schema.planEntry.ideaId))
    .where(eq(schema.planEntry.tripId, route.trip.id))
    .all();
  const segmentsByLeg = selectedSegmentsByLeg(route.legs, route.segments);
  return tripOutings({
    stops: route.stops,
    legs: route.legs.map((leg) => {
      const segments = segmentsByLeg.get(leg.id) ?? [];
      const ends = [leg.fromStopId, leg.toStopId].map(
        (id) => route.stops.find((s) => s.id === id)?.destinationId,
      );
      return {
        ...leg,
        segments,
        given: givenStopovers(leg, route.stopovers, segments, route.destinations, ends),
      };
    }),
    destinations: route.destinations,
    visits,
    areas,
  });
}
