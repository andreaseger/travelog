import { schema } from "@travelog/domain/db";
import {
  type Area,
  givenStopovers,
  legFlies,
  legModes,
  type NearIdea,
  positionOf,
  selectedSegmentsByLeg,
  tripAreas,
  tripOutings,
} from "@travelog/domain/rules";
import { eq } from "drizzle-orm";
import { loadCities } from "./cities.ts";
import type { Q } from "./core.ts";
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

/** The area of every Idea of the Trip. */
export function areasOf(q: Q, route: Route): Map<string, Area> {
  const ideas: NearIdea[] = q
    .select({
      id: schema.idea.id,
      name: schema.idea.name,
      destinationId: schema.idea.destinationId,
      priority: schema.idea.priority,
      lat: schema.idea.lat,
      lng: schema.idea.lng,
    })
    .from(schema.idea)
    .where(eq(schema.idea.tripId, route.trip.id))
    .all()
    .map((idea) => ({ ...idea, city: cityAt(idea) }));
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
