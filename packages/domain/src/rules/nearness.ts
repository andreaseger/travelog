import { distanceMeters, type LatLng } from "./hops.ts";

// An Idea belongs to the Trip and its spot on the map (ADR 0006). These rules say what that means
// for a Stop, a day and the route: which Ideas are in a city, which are near it, which lie on the
// way to the next one, and what the areas they form are called. Server and web both use them.

/** As far from a Destination's centre as an Idea still counts as in the city. */
export const CITY_KM = 20;
/** How far a day usually goes from a Stop, until the user sets another reach for it. */
export const DEFAULT_REACH_KM = 130;
export const MAX_REACH_KM = 2000;
/** A place is on the way when going through it is at most this much longer than going straight. */
const DETOUR = 1.12;
/** Ideas no listed city is close to form an area when they are this close to its first one. */
const CLUSTER_KM = 15;

export type Located = { lat: number | null; lng: number | null };

/** A Destination, as far as nearness is concerned. */
export type NearDestination = Located & { id: string; name: string; reachKm: number };

/** The listed city an Idea is closest to, looked up by the server. */
export type NearCity = { name: string; lat: number; lng: number };

/** An Idea, as far as nearness is concerned. `destinationId` is its pin: "Keep with Kyoto". */
export type NearIdea = Located & {
  id: string;
  name: string;
  destinationId: string | null;
  priority: string;
  city: NearCity | null;
};

export const positionOf = (at: Located | null | undefined): LatLng | null =>
  at && at.lat !== null && at.lng !== null ? { lat: at.lat, lng: at.lng } : null;

/** In a straight line; null when one of them has no location. */
export function kmBetween(a: Located | null | undefined, b: Located | null | undefined): number | null {
  const from = positionOf(a);
  const to = positionOf(b);
  return from && to ? distanceMeters(from, to) / 1000 : null;
}

type Pinned = Located & { destinationId: string | null };

/** In the city, or kept with it wherever it is. */
export function isInCity(idea: Pinned, destination: Located & { id: string }): boolean {
  return idea.destinationId === destination.id || (kmBetween(idea, destination) ?? Infinity) <= CITY_KM;
}

/** In the city or within its reach. */
export function isWithinReach(idea: Pinned, destination: Located & { id: string; reachKm: number }) {
  return (
    isInCity(idea, destination) ||
    (kmBetween(idea, destination) ?? Infinity) <= Math.max(CITY_KM, destination.reachKm)
  );
}

/** Whether going from one place to the other through `at` is only a small detour. */
export function isOnTheWay(at: Located, from: Located, to: Located): boolean {
  const straight = kmBetween(from, to);
  const before = kmBetween(from, at);
  const after = kmBetween(at, to);
  return !!straight && before !== null && after !== null && before + after <= straight * DETOUR;
}

/** Ideas close together, with one name. */
export type Area = Located & {
  /** Stable while its Ideas change: the Destination, the listed city, or the Idea it is named after. */
  key: string;
  name: string;
  /** Set when it is one of the Trip's Destinations. */
  destinationId: string | null;
};

const priorityOrder: Record<string, number> = { must: 0, want: 1, maybe: 2 };

/**
 * The area of every Idea of a Trip: the Destination it is kept with or lies in, else the listed
 * city it is closest to, else the Ideas around it. An Idea alone in its area gives it its own
 * name. One without a location or a pin has no area.
 */
export function tripAreas(
  ideas: readonly NearIdea[],
  destinations: readonly (Located & { id: string; name: string })[],
): Map<string, Area> {
  const groups = new Map<
    string,
    { name: string; destination?: Located & { id: string }; ideas: NearIdea[] }
  >();
  const add = (key: string, name: string, idea: NearIdea, destination?: Located & { id: string }) => {
    const group = groups.get(key);
    if (group) group.ideas.push(idea);
    else groups.set(key, { name, destination, ideas: [idea] });
  };
  const unlisted: NearIdea[] = [];
  for (const idea of ideas) {
    const own = destinations.find((d) => d.id === idea.destinationId) ?? closest(idea, destinations, CITY_KM);
    if (own) add(own.id, own.name, idea, own);
    else if (!positionOf(idea)) continue;
    else if (idea.city) add(cityKey(idea.city), idea.city.name, idea);
    else unlisted.push(idea);
  }
  // Named after the one that matters most, and in the same order whatever the list's order is.
  const leaders: NearIdea[] = [];
  unlisted.sort(
    (a, b) =>
      (priorityOrder[a.priority] ?? 3) - (priorityOrder[b.priority] ?? 3) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  for (const idea of unlisted) {
    const leader = closest(idea, leaders, CLUSTER_KM) ?? idea;
    if (leader === idea) leaders.push(idea);
    add(`idea:${leader.id}`, leader.name, idea);
  }

  const areas = new Map<string, Area>();
  for (const [key, { name, destination, ideas: members }] of groups) {
    const only = !destination && members.length === 1 ? members[0]! : null;
    const area: Area = {
      key: only ? `idea:${only.id}` : key,
      name: only?.name ?? name,
      ...(positionOf(destination) ?? middle(members)),
      destinationId: destination?.id ?? null,
    };
    for (const idea of members) areas.set(idea.id, area);
  }
  return areas;
}

const cityKey = (city: NearCity) => `city:${city.name}:${city.lat.toFixed(1)},${city.lng.toFixed(1)}`;

function closest<T extends Located>(at: Located, places: readonly T[], withinKm: number): T | undefined {
  let best: { place: T; km: number } | undefined;
  for (const place of places) {
    const km = kmBetween(at, place);
    if (km !== null && km <= withinKm && (!best || km < best.km)) best = { place, km };
  }
  return best?.place;
}

function middle(places: readonly Located[]): Located {
  const points = places.flatMap((p) => positionOf(p) ?? []);
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  return points.length
    ? { lat: mean(points.map((p) => p.lat)), lng: mean(points.map((p) => p.lng)) }
    : { lat: null, lng: null };
}

export type IdeaGroup<T> = { area: Area; /** From the Stop's Destination. */ km: number; ideas: T[] };

/**
 * A Stop's Ideas: those in its city, then the areas within reach by distance, then, on a Stop
 * followed by another one, the areas on the way there. An Idea near two Stops shows in both.
 */
export function ideasAround<T extends NearIdea>(input: {
  destination: NearDestination;
  /**
   * The next Stop's Destination, or null, also when you fly there. Its own city is where you go,
   * not on the way.
   */
  next: (Located & { id: string }) | null;
  ideas: readonly T[];
  areas: ReadonlyMap<string, Area>;
}): { city: T[]; near: IdeaGroup<T>[]; onTheWay: IdeaGroup<T>[] } {
  const { destination, next, areas } = input;
  const city: T[] = [];
  const near = new Map<string, IdeaGroup<T>>();
  const onTheWay = new Map<string, IdeaGroup<T>>();
  for (const idea of input.ideas) {
    if (isInCity(idea, destination)) {
      city.push(idea);
      continue;
    }
    const area = areas.get(idea.id);
    if (!area || !positionOf(idea)) continue;
    const groups = isWithinReach(idea, destination)
      ? near
      : next && !isInCity(idea, next) && isOnTheWay(idea, destination, next)
        ? onTheWay
        : null;
    if (!groups) continue;
    const group = groups.get(area.key);
    if (group) group.ideas.push(idea);
    else
      groups.set(area.key, {
        area,
        km: kmBetween(destination, area) ?? kmBetween(destination, idea)!,
        ideas: [idea],
      });
  }
  const byDistance = (groups: Map<string, IdeaGroup<T>>) => [...groups.values()].sort((a, b) => a.km - b.km);
  return { city, near: byDistance(near), onTheWay: byDistance(onTheWay) };
}

/** What an area is to the route: in a Stop's city, within a Stop's reach, on the way, or on its own. */
export type AreaPlace =
  | { kind: "in"; stopId: string }
  | { kind: "near"; stopId: string; km: number }
  | { kind: "onTheWay"; fromStopId: string; toStopId: string }
  /** `km` to the nearest Stop, if the route has any. */
  | { kind: "alone"; nearest: { stopId: string; km: number } | null };

export function areaOnRoute(
  area: Area,
  /** In route order. `flies`: the Leg to the next one is a flight, so nothing is on the way. */
  stops: readonly { id: string; destination: NearDestination; flies?: boolean }[],
): AreaPlace {
  const at = { ...area, destinationId: area.destinationId };
  const own = stops.find((s) => isInCity(at, s.destination));
  if (own) return { kind: "in", stopId: own.id };
  const [nearest] = stops
    .flatMap(({ id, destination }) => {
      const km = kmBetween(area, destination);
      return km === null ? [] : [{ stopId: id, km, reachKm: destination.reachKm }];
    })
    .sort((a, b) => a.km - b.km);
  const [near] = stops
    .flatMap(({ id, destination }) => {
      const km = kmBetween(area, destination);
      return km !== null && km <= destination.reachKm ? [{ stopId: id, km }] : [];
    })
    .sort((a, b) => a.km - b.km);
  if (near) return { kind: "near", ...near };
  for (let i = 0; i + 1 < stops.length; i++) {
    const [from, to] = [stops[i]!, stops[i + 1]!];
    if (!from.flies && isOnTheWay(area, from.destination, to.destination))
      return { kind: "onTheWay", fromStopId: from.id, toStopId: to.id };
  }
  return { kind: "alone", nearest: nearest ? { stopId: nearest.stopId, km: nearest.km } : null };
}

/** A scheduled Idea: `id` is the Idea's, `entryId` the Day Plan entry's. */
export type NearVisit = Pinned & {
  id: string;
  entryId: string;
  name: string;
  date: string;
  position: number;
  status: string;
};

/** Where a day goes outside the city: a Day Trip, or a Stopover on a Travel Day. */
export type Outing<V = NearVisit> = {
  kind: "dayTrip" | "stopover";
  area: Area;
  /** In the day's order. */
  visits: V[];
};

type OutingStop = { id: string; destinationId: string; arriveDate: string; departDate: string };
type OutingLeg = {
  id: string;
  fromStopId: string | null;
  toStopId: string | null;
  /** Of its selected Leg Option, in order. */
  segments: readonly {
    departDate: string;
    arriveDate: string;
    fromLat: number | null;
    fromLng: number | null;
    toLat: number | null;
    toLng: number | null;
  }[];
};

/** A Visit this close to where a Leg departs or arrives is the airport or station itself. */
const LEG_END_KM = 3;
/** A place that says it is an airport, a station or a terminal. */
const HUB_NAME =
  /(\b(airport|station|terminal|flughafen|bahnhof|aéroport)|空港|机场|機場|駅|车站|車站|火车站|공항|역)(\s+(t|terminal\s*)?\d+)?$/i;

/**
 * The Day Trips and Stopovers of the Trip, from its Visits alone. An area visited outside the city
 * is a Day Trip on a day at one Stop. On a Travel Day it is a Stopover, whichever way it lies: you
 * are between two cities anyway, and an evening train leaves time for one in the other direction.
 * The airport or station you leave or arrive by is neither, unless more is visited there. Each date
 * and each Leg has its areas in the order of the Visits; skipped ones don't count.
 */
export function tripOutings<V extends NearVisit>(input: {
  /** In route order. */
  stops: readonly OutingStop[];
  legs: readonly OutingLeg[];
  destinations: readonly (Located & { id: string })[];
  visits: readonly V[];
  areas: ReadonlyMap<string, Area>;
}): { byDate: Map<string, Outing<V>[]>; byLeg: Map<string, Outing<V>[]> } {
  const { stops, legs, areas } = input;
  const byDate = new Map<string, Outing<V>[]>();
  const byLeg = new Map<string, Outing<V>[]>();
  const dates = new Map<string, V[]>();
  for (const visit of input.visits) {
    if (visit.status === "skipped") continue;
    const there = dates.get(visit.date);
    if (there) there.push(visit);
    else dates.set(visit.date, [visit]);
  }
  const ends = legs.flatMap(({ segments }) => {
    const [first, last] = [segments[0], segments.at(-1)];
    return first && last
      ? [
          { date: first.departDate, lat: first.fromLat, lng: first.fromLng },
          { date: last.arriveDate, lat: last.toLat, lng: last.toLng },
        ]
      : [];
  });

  for (const [date, visits] of [...dates].sort(([a], [b]) => a.localeCompare(b))) {
    const around = stopsAround(stops, date);
    const here = around.flatMap((s) => input.destinations.find((d) => d.id === s.destinationId) ?? []);
    const [first, last] = [around[0], around.at(-1)];
    if (!first || !last || here.length === 0) continue;
    const kind = first.destinationId === last.destinationId ? "dayTrip" : "stopover";
    const isHub = (v: V) =>
      HUB_NAME.test(v.name.trim()) ||
      ends.some((e) => e.date === date && (kmBetween(v, e) ?? Infinity) <= LEG_END_KM);
    const groups = new Map<string, Outing<V>>();
    for (const visit of visits.sort((a, b) => a.position - b.position)) {
      const area = areas.get(visit.id);
      if (!area || here.some((d) => isInCity(visit, d))) continue;
      // Without a location on either side, only a pin can say it is somewhere else.
      if (positionOf(visit) && !here.some(positionOf)) continue;
      const group = groups.get(area.key);
      if (group) group.visits.push(visit);
      else groups.set(area.key, { kind, area, visits: [visit] });
    }
    const outings = [...groups.values()].filter((g) => !g.visits.every(isHub));
    if (outings.length === 0) continue;
    byDate.set(date, outings);
    const leg = kind === "stopover" && legs.find((l) => l.fromStopId === first.id && l.toStopId === last.id);
    if (!leg) continue;
    const known = byLeg.get(leg.id) ?? [];
    for (const outing of outings) {
      const same = known.find((o) => o.area.key === outing.area.key);
      if (same) same.visits = [...same.visits, ...outing.visits];
      else known.push({ ...outing });
    }
    byLeg.set(leg.id, known);
  }
  return { byDate, byLeg };
}

/** For each Leg, by id, the areas its Travel Day visits between the two Stops, in order. */
export const stopoversOf = <V extends NearVisit>(input: Parameters<typeof tripOutings<V>>[0]) =>
  tripOutings(input).byLeg;

/** The Stops of a date, in route order; between two Stops with none on the day itself, both. */
export function stopsAround<T extends { arriveDate: string; departDate: string }>(
  stops: readonly T[],
  date: string,
): T[] {
  const today = stops.filter((s) => s.arriveDate <= date && date <= s.departDate);
  if (today.length) return today;
  const before = stops.findLast((s) => s.departDate < date);
  const after = stops.find((s) => s.arriveDate > date);
  return before && after ? [before, after] : [];
}

/** "Day trip · Mutianyu", "Stopover · Taiyuan". */
export const outingText = ({ kind, area }: Pick<Outing, "kind" | "area">) =>
  `${kind === "stopover" ? "Stopover" : "Day trip"} · ${area.name}`;

/**
 * What the local names around a place are written in (BCP 47): the language of the Destination it
 * is kept with or within reach of, else of its listed city's country, else null.
 */
export function languageAt(
  at: Pinned & { city: { lang: string | null } | null },
  destinations: readonly (NearDestination & { lang: string | null })[],
): string | null {
  const kept = destinations.find((d) => d.id === at.destinationId);
  if (kept) return kept.lang;
  const near = closest(at, destinations, Infinity);
  return near && isWithinReach(at, near) ? near.lang : (at.city?.lang ?? near?.lang ?? null);
}
