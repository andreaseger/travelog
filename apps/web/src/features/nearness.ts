import {
  areaOnRoute,
  type Area,
  CITY_KM,
  ideasAround,
  isInCity,
  isOnTheWay,
  isWithinReach,
  kmBetween,
  languageAt,
  legFlies,
  type Outing,
  tripAreas,
  tripOutings,
} from "@travelog/domain/rules";
import { useIdeas, type Idea, type IdeaScope } from "../data/board.ts";
import type { Overview } from "../data/trip.ts";

// Where the Trip's Ideas are, seen from its Stops and days (ADR 0006): the shared nearness rules on
// the cached overview and Ideas, so a queued or optimistic change shows in every label at once.

type Stop = Overview["stops"][number];
type Destination = Overview["destinations"][number];
/** What a place needs to be found on the map: an Idea, or the one a Day Plan entry carries. */
export type Placed = Pick<Idea, "destinationId" | "lat" | "lng"> & { city?: Idea["city"] };

export type Nearness = {
  /** By Idea id; an Idea without a location or a pin has none. */
  areas: ReadonlyMap<string, Area>;
  /** The Day Trips and Stopovers of a date, in the order of the day. */
  outings: ReadonlyMap<string, Outing[]>;
};

const none: readonly Idea[] = [];
const known = new WeakMap<readonly Idea[], { overview: Overview; nearness: Nearness }>();

/** Worked out once for each pair of overview and Ideas, however many parts of a screen ask. */
export function nearnessOf(overview: Overview, ideas: readonly Idea[]): Nearness {
  const before = known.get(ideas);
  if (before?.overview === overview) return before.nearness;
  const areas = tripAreas(ideas, overview.destinations);
  const visits = ideas.flatMap(({ id, name, destinationId, lat, lng, visits }) =>
    visits.map((v) => ({ ...v, id, name, destinationId, lat, lng })),
  );
  const { byDate } = tripOutings({
    stops: overview.stops,
    legs: overview.legs.map((leg) => ({
      ...leg,
      given: leg.stopovers.filter((s) => s.given),
      segments: leg.selected?.segments ?? [],
    })),
    destinations: overview.destinations,
    visits,
    areas,
  });
  const nearness = { areas, outings: byDate };
  known.set(ideas, { overview, nearness });
  return nearness;
}

/** "Day Trip to Nara", "Stopover in Himeji". */
export const outingWords = ({ kind, area }: Pick<Outing, "kind" | "area">) =>
  `${outingKind(kind)} ${area.name}`;

/** What stands before the place: "Day Trip to". */
export const outingKind = (kind: Outing["kind"]) => (kind === "stopover" ? "Stopover in" : "Day Trip to");

/** The Trip's Ideas, or all there are, and where they are. */
export function useNearness(tripId: string, overview: Overview, scope?: IdeaScope) {
  const query = useIdeas(tripId, scope);
  const ideas = query.data ?? none;
  return { query, ideas, ...nearnessOf(overview, ideas) };
}

export const destinationOfStop = (overview: Overview, stop: Stop) =>
  overview.destinations.find((d) => d.id === stop.destinationId)!;

/** Whether the Leg from a Stop to the next one is a flight, with nothing on its way. */
export function fliesOn(overview: Overview, stop: Stop) {
  const next = overview.stops[stop.number];
  const leg = overview.legs.find((l) => l.fromStopId === stop.id && next && l.toStopId === next.id);
  return !!leg && legFlies(leg);
}

/** A Stop's Ideas: in its city, near it by distance, on the way to the next Stop. */
export function stopIdeas(overview: Overview, stop: Stop, ideas: readonly Idea[], areas: Nearness["areas"]) {
  const next = overview.stops[stop.number];
  return ideasAround({
    destination: destinationOfStop(overview, stop),
    next: next && !fliesOn(overview, stop) ? destinationOfStop(overview, next) : null,
    ideas,
    areas,
  });
}

/** The Stopovers of a date, each with the Ideas around it. */
export function stopoversOn(overview: Overview, date: string, ideas: readonly Idea[]) {
  return overview.legs.flatMap((leg) =>
    leg.stopovers
      .filter((s) => (s.visits.length ? s.visits.some((v) => v.date === date) : s.date === date))
      .map((stopover) => ({
        stopover,
        ideas: ideas.filter((i) => (kmBetween(i, stopover) ?? Infinity) <= CITY_KM),
      })),
  );
}

/** What an area is to the route. */
export const areaPlace = (overview: Overview, area: Area) =>
  areaOnRoute(
    area,
    overview.stops.map((stop) => ({
      id: stop.id,
      destination: destinationOfStop(overview, stop),
      flies: fliesOn(overview, stop),
    })),
  );

/** The language of a place's local name. */
export const languageOf = (overview: Overview, at: Placed) =>
  languageAt({ ...at, city: at.city ?? null }, overview.destinations) ?? undefined;

/**
 * The days a place can be planned on without a long way: those of the Stops it is in or near, and
 * the Travel Days that pass it.
 */
export function daysNear(overview: Overview, at: Placed): Overview["days"] {
  const { stops } = overview;
  const near = new Set(
    stops.filter((s) => isWithinReach(at, destinationOfStop(overview, s))).map((s) => s.id),
  );
  const passing = new Set(
    stops.flatMap((from, i) => {
      const to = stops[i + 1];
      return to &&
        !fliesOn(overview, from) &&
        isOnTheWay(at, destinationOfStop(overview, from), destinationOfStop(overview, to))
        ? [`${from.id} ${to.id}`]
        : [];
    }),
  );
  return overview.days.filter(
    (day) =>
      day.stopIds.some((id) => near.has(id)) ||
      day.stopIds.some((id, i) => passing.has(`${id} ${day.stopIds[i + 1]}`)),
  );
}

export const kmText = (km: number) => `${Math.max(1, Math.round(km)).toLocaleString("en")} km`;

/**
 * Where an Idea is, in a few words, seen from a Destination: "In Osaka", "Nara, 30 km away". From
 * nowhere in particular just its area. Null for one without a place.
 */
export function whereIs(
  at: Placed & { id: string; name: string },
  areas: Nearness["areas"],
  from?: Destination | null,
): string | null {
  if (from && isInCity(at, from)) return `In ${from.name}`;
  const area = areas.get(at.id);
  const km = from ? kmBetween(at, from) : null;
  const name = area && area.name !== at.name ? area.name : null;
  if (km === null) return name;
  return name ? `${name}, ${kmText(km)} away` : `${kmText(km)} from ${from!.name}`;
}
