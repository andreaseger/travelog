import type { SegmentMode } from "../schema/trip.ts";
import { distanceMeters } from "./hops.ts";
import { legOptionModes } from "./modes.ts";
import {
  bestPlace,
  CITY_KM,
  type GivenStopover,
  isInCity,
  isWithinReach,
  kmBetween,
  type Located,
  type NearDestination,
  positionOf,
  type Stopover,
  stopsAround,
} from "./nearness.ts";
import type { RouteLeg, RouteLegOption, RouteSegment, RouteStop } from "./route.ts";

// A Leg with Stopovers consists of rides: from the first Stop to the first Stopover, on to the
// next, and so on to the second Stop. A Leg Option covers some of them in a row, from the Stopover
// it starts at to the one it ends at (none for the Leg's own Stops): the whole Leg unless someone
// says otherwise, so what was chosen or booked before a Stopover appeared goes on counting for all
// of it. What is chosen is kept where it starts: on the Leg for the first ride, on the stored
// Stopover for a ride leaving it. Walking from choice to choice gives how the Leg is travelled,
// and no ride is ever covered twice.

/** A Stopover set on the Leg, as stored. */
export type StoredStopover = Located & {
  id: string;
  legId: string;
  position: number;
  name: string;
  /** The Leg Option chosen for the ride leaving it. */
  selectedOptionId: string | null;
};

/**
 * Rides in a row with one Leg Option chosen for them, or one ride without any. `from` and `to` are
 * places on the Leg: 0 is its first Stop, 1 its first Stopover, and one more than there are
 * Stopovers its second Stop.
 */
export type RideRun<O> = { from: number; to: number; option: O | null };

const byPosition = (a: StoredStopover, b: StoredStopover) =>
  a.position - b.position || a.id.localeCompare(b.id);

/** A Leg's stored Stopovers in order. */
export const storedOn = <T extends StoredStopover>(legId: string, stored: readonly T[]): T[] =>
  stored.filter((s) => s.legId === legId).sort(byPosition);

type Spanning = Pick<RouteLegOption, "id" | "legId" | "fromStopoverId" | "toStopoverId">;

/** The places a Leg Option starts and ends at, among Stopovers in order (see `RideRun`). */
export function spanOf(
  option: Pick<Spanning, "fromStopoverId" | "toStopoverId">,
  stopovers: readonly { id: string | null }[],
): { from: number; to: number } {
  const place = (id: string | null | undefined) => (id ? stopovers.findIndex((s) => s.id === id) + 1 : 0);
  const from = place(option.fromStopoverId);
  const to = place(option.toStopoverId) || stopovers.length + 1;
  return to > from ? { from, to } : { from, to: from + 1 };
}

/** How a Leg is travelled: its rides in order, those with one Leg Option chosen for them together. */
export function legRuns<O extends Spanning>(
  leg: Pick<RouteLeg, "id" | "selectedOptionId">,
  /** All of the Leg's Stopovers in order; those not stored have no `id`. */
  stopovers: readonly { id: string | null }[],
  stored: readonly StoredStopover[],
  options: readonly O[],
): RideRun<O>[] {
  const runs: RideRun<O>[] = [];
  let at = 0;
  while (at <= stopovers.length) {
    const id =
      at === 0
        ? leg.selectedOptionId
        : (stored.find((s) => s.id === stopovers[at - 1]!.id)?.selectedOptionId ?? null);
    const option = options.find((o) => o.id === id && o.legId === leg.id) ?? null;
    const to = option ? Math.max(at + 1, spanOf(option, stopovers).to) : at + 1;
    runs.push({ from: at, to, option });
    at = to;
  }
  return runs;
}

/** The ids of everything chosen on a Leg, in the order it is travelled. */
export function chosenOptions(
  leg: Pick<RouteLeg, "id" | "selectedOptionId">,
  stored: readonly StoredStopover[],
  options: readonly Spanning[],
): string[] {
  const own = storedOn(leg.id, stored);
  return legRuns(leg, own, own, options).flatMap(({ option }) => (option ? [option.id] : []));
}

/**
 * The Stopovers a Leg has whatever is planned there, in order: the stored ones, and the
 * Destinations its Segments name as their Stopover, unless a stored one is there already.
 */
export function givenStopovers(
  leg: Pick<RouteLeg, "id">,
  stored: readonly StoredStopover[],
  /** Of its selected Leg Options, in order. */
  segments: readonly { id: string; stopoverDestinationId?: string | null }[],
  destinations: readonly (Located & { id: string; name: string })[],
  /** The Destinations of its two Stops. */
  ends: readonly (string | undefined)[],
): GivenStopover[] {
  const given: GivenStopover[] = storedOn(leg.id, stored).map(({ id, name, lat, lng }) => ({
    key: id,
    id,
    name,
    lat,
    lng,
  }));
  const [from, to] = ends.map((id) => destinations.find((d) => d.id === id));
  for (const segment of segments) {
    const at = destinations.find((d) => d.id === segment.stopoverDestinationId);
    if (!at || ends.includes(at.id)) continue;
    if (given.some((g) => (kmBetween(g, at) ?? (g.name === at.name ? 0 : Infinity)) <= CITY_KM)) continue;
    const stopover = { key: `segment:${segment.id}`, id: null, name: at.name, lat: at.lat, lng: at.lng };
    given.splice(bestPlace(at, from, given, to), 0, stopover);
  }
  return given;
}

/** One ride of a Leg, with how it is travelled. */
export type Ride = {
  /** The keys of the Stopovers it starts and ends at; null is the Leg's own Stop. */
  from: string | null;
  to: string | null;
  optionId: string | null;
  /** Its Leg Option covers other rides too. */
  shared: boolean;
  /** The title of its Leg Option. */
  title: string | null;
  bookingStatus: string | null;
  /**
   * One for each of its Segments, in the same order: the Android app reads a Segment's mode here.
   * Without any, the mode its Leg Option is tagged with, or all of the Leg Option's when it can't be
   * told which are travelled on it.
   */
  modes: SegmentMode[];
  /**
   * The Segments of its Leg Option that are travelled on it. One that runs straight through a
   * Stopover, or can't be told apart, is with the first ride of its Leg Option.
   */
  segmentIds: string[];
};

type RideSegment = {
  id: string;
  mode?: SegmentMode;
  fromName: string;
  fromLat?: number | null;
  fromLng?: number | null;
  toName: string;
  toLat?: number | null;
  toLng?: number | null;
};
type RideOption = RouteLegOption & { title?: string | null; segments: readonly RideSegment[] };

/**
 * The Segments of a Leg Option by the rides it covers; `between` are the Stopovers it goes through.
 * A ride nothing is entered for yet has none. Null when they can't be told apart, such as one that
 * runs straight through.
 */
function segmentsByRide<S extends RideSegment>(
  segments: readonly S[],
  between: readonly (Located & { name: string })[],
): S[][] | null {
  // Where the next ride begins: after the last Segment that arrives there with more to come, else
  // with the first one that leaves from there.
  const cuts = between.map((at) => {
    const arrivals = segments.flatMap((s, i) =>
      isAt(s.toLat ?? null, s.toLng ?? null, s.toName, at) ? [i + 1] : [],
    );
    return (
      arrivals.findLast((cut) => cut < segments.length) ??
      arrivals[0] ??
      segments.findIndex((s) => isAt(s.fromLat ?? null, s.fromLng ?? null, s.fromName, at))
    );
  });
  if (cuts.every((cut, i) => cut >= (cuts[i - 1] ?? 0)))
    return [0, ...cuts].map((cut, i) => segments.slice(cut, cuts[i]));
  return segments.length === between.length + 1 ? segments.map((s) => [s]) : null;
}

/** The rides of a Leg, one more than it has Stopovers. */
export function legRides<O extends RideOption>(
  leg: Pick<RouteLeg, "id" | "selectedOptionId">,
  stopovers: readonly (Located & { id: string | null; key: string; name: string })[],
  stored: readonly StoredStopover[],
  options: readonly O[],
): Ride[] {
  return legRuns(leg, stopovers, stored, options).flatMap(({ from, to, option }) => {
    const all = option?.segments ?? [];
    const split = segmentsByRide(all, stopovers.slice(from, to - 1));
    return Array.from({ length: to - from }, (_, i) => {
      const segments = split ? split[i]! : i === 0 ? all : [];
      return {
        from: stopovers[from + i - 1]?.key ?? null,
        to: stopovers[from + i]?.key ?? null,
        optionId: option?.id ?? null,
        shared: to - from > 1,
        title: option?.title ?? null,
        bookingStatus: option?.bookingStatus ?? null,
        modes: option
          ? legOptionModes({
              mode: option.mode ?? null,
              segments: (split ? segments : all).flatMap(({ mode }) => (mode ? [{ mode }] : [])),
            })
          : [],
        segmentIds: segments.map((s) => s.id),
      };
    });
  });
}

/** What is chosen for all of a Leg, put in one Booking Status: the weakest of its rides. */
export function runsStatus<S extends string>(runs: readonly RideRun<{ bookingStatus: S }>[]) {
  const order = ["idea", "cancelled", "planned", "booked", "noBooking"];
  const [weakest] = runs
    .flatMap(({ option }) => (option ? [option.bookingStatus] : []))
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  if (!weakest) return null;
  return runs.every((r) => r.option) || !["booked", "noBooking"].includes(weakest) ? weakest : "planned";
}

// Travel times where nothing says any, deliberately rough like those of a Hop.

/** Tracks and roads between cities are longer than the straight line. */
const DETOUR = 1.2;
/** Getting to the station and waiting, minutes. */
const OVERHEAD_MIN = 20;
/** Getting out of town and up to speed: the first 50 km at 60 km/h. */
const SLOW_KM = 50;
const FAST_KMH: Record<SegmentMode, number> = { train: 200, bus: 80, car: 80, ferry: 40, flight: 700 };
const FLIGHT_OVERHEAD_MIN = 150;

/** About how long a ride between two cities takes, in minutes: by train unless something says else. */
export function estimateRide(from: Located, to: Located, mode: SegmentMode = "train"): number {
  const [a, b] = [positionOf(from), positionOf(to)];
  if (!a || !b) return 0;
  const km = (distanceMeters(a, b) / 1000) * (mode === "flight" ? 1 : DETOUR);
  if (mode === "flight") return round5(FLIGHT_OVERHEAD_MIN + (km / FAST_KMH.flight) * 60);
  const slow = Math.min(km, SLOW_KM);
  const slowKmh = Math.min(60, FAST_KMH[mode]);
  return round5(OVERHEAD_MIN + (slow / slowKmh) * 60 + ((km - slow) / FAST_KMH[mode]) * 60);
}

const round5 = (minutes: number) => Math.round(minutes / 5) * 5;

// The Travel Day: which rides it has that no Segment gives a time for, and where its Visits go.

/** A ride on a Travel Day that no Segment says the times of, as a block of the Day Plan. */
export type DayRide = {
  /** "ride:0" for the first ride of the Leg, … */
  key: string;
  legId: string;
  /** The keys of the Stopovers it starts and ends at; null is the Leg's own Stop. */
  from: string | null;
  to: string | null;
  fromName: string;
  toName: string;
  fromLat: number | null;
  fromLng: number | null;
  toLat: number | null;
  toLng: number | null;
  modes: SegmentMode[];
  bookingStatus: string | null;
  /** An estimate by distance. */
  minutes: number;
  /** The key of the Segment block it comes before; null after all of them. */
  before: string | null;
};

type TravelPlace = NearDestination;

/**
 * What a day between two Stops needs to put its Visits in order: where it leaves from and goes to,
 * its Stopovers with the key of the block you arrive there by, and the rides without times.
 */
export type DayTravel = {
  from: TravelPlace | null;
  to: TravelPlace | null;
  stopovers: (Located & { key: string; name: string; afterBlock: string | null; entryIds: string[] })[];
  rides: DayRide[];
};

type TravelSegment = RouteSegment & {
  fromLat: number | null;
  fromLng: number | null;
  toLat: number | null;
  toLng: number | null;
};

const AFTERNOON = "13:00";

/** Null on a day that stays at one Stop, or that reaches the first one. */
export function dayTravel<V extends { entryId: string; date: string }>(input: {
  date: string;
  /** In route order. */
  stops: readonly RouteStop[];
  destinations: readonly NearDestination[];
  legs: readonly RouteLeg[];
  options: readonly RouteLegOption[];
  segments: readonly TravelSegment[];
  stored: readonly StoredStopover[];
  stopovers: ReadonlyMap<string, readonly Stopover<V & { id: string }>[]>;
}): DayTravel | null {
  const { date } = input;
  const around = stopsAround(input.stops, date);
  const [first, last] = [around[0], around.at(-1)];
  if (!first || !last) return null;
  const placeOf = (stop: RouteStop) => {
    const d = input.destinations.find((d) => d.id === stop.destinationId);
    return d ? { id: d.id, name: d.name, lat: d.lat, lng: d.lng, reachKm: d.reachKm } : null;
  };
  if (first === last)
    return first.departDate === date ? { from: placeOf(first), to: null, stopovers: [], rides: [] } : null;
  if (first.destinationId === last.destinationId) return null;
  const [from, to] = [placeOf(first), placeOf(last)];
  const leg = input.legs.find((l) => l.fromStopId === first.id && l.toStopId === last.id);
  const all = (leg && input.stopovers.get(leg.id)) ?? [];
  const isHere = (s: (typeof all)[number]) =>
    s.visits.length ? s.visits.some((v) => v.date === date) : s.date === date;
  if (!leg || !all.some(isHere)) return { from, to, stopovers: [], rides: [] };

  const options = input.options
    .filter((o) => o.legId === leg.id)
    .map((o) => ({
      ...o,
      segments: input.segments.filter((s) => s.legOptionId === o.id).sort((a, b) => a.position - b.position),
    }));
  const runs = legRuns(leg, all, input.stored, options);
  const rides = legRides(leg, all, input.stored, options);
  const under = runs.flatMap(({ option, ...run }) =>
    (option?.segments ?? [])
      .filter((s) => s.departDate === date || (s.arriveDate === date && s.departDate < date))
      .map((s) => ({ ...run, segment: s, key: `${s.departDate < date ? "arrival" : "segment"}:${s.id}` })),
  );
  /** How many of the day's Segments come before being at a place of the Leg; null when they pass it by. */
  const before = (place: number): number | null => {
    const stopover = all[place - 1]!;
    const crossing = under.filter((u) => u.from < place && place < u.to);
    const settled = under.filter((u) => u.to <= place).length;
    if (crossing.length === 0) return settled;
    const at = { ...stopover, visits: undefined };
    const reaches = crossing.findLastIndex((u) =>
      isAt(u.segment.toLat, u.segment.toLng, u.segment.toName, at),
    );
    if (reaches >= 0) return settled + reaches + 1;
    const leaves = crossing.findIndex((u) =>
      isAt(u.segment.fromLat, u.segment.fromLng, u.segment.fromName, at),
    );
    if (leaves >= 0) return settled + leaves;
    // Booked straight through: a train in the afternoon leaves the morning for it.
    const late = crossing.findIndex(
      (u) => u.segment.departDate === date && u.segment.departTime >= AFTERNOON,
    );
    return late >= 0 ? settled + late : null;
  };

  const ride = (index: number, next: number): DayRide => {
    const [a, b] = [all[index - 1] ?? from, all[index] ?? to];
    const { from: fromKey, to: toKey, modes, bookingStatus } = rides[index]!;
    return {
      key: `ride:${index}`,
      legId: leg.id,
      from: fromKey,
      to: toKey,
      fromName: a?.name ?? "?",
      toName: b?.name ?? "?",
      fromLat: a?.lat ?? null,
      fromLng: a?.lng ?? null,
      toLat: b?.lat ?? null,
      toLng: b?.lng ?? null,
      modes,
      bookingStatus,
      minutes: a && b ? estimateRide(a, b, modes[0]) : 0,
      before: under[next]?.key ?? null,
    };
  };

  const travel: DayTravel = { from, to, stopovers: [], rides: [] };
  let done = 0;
  /** Whether the day already has you at the place before the next one, so a ride leads on from it. */
  let connected = date === first.departDate;
  let passedBy = false;
  all.forEach((stopover, i) => {
    if (!isHere(stopover)) return;
    const place = i + 1;
    const count = before(place);
    let afterBlock: string | null;
    if (count === null) {
      // Only once the ride is over is there time for it.
      passedBy = true;
      done = under.length;
      afterBlock = under.at(-1)!.key;
    } else if (count > done) {
      done = count;
      afterBlock = under[count - 1]!.key;
    } else if (connected && !passedBy) {
      const next = ride(i, done);
      travel.rides.push(next);
      afterBlock = next.key;
    } else afterBlock = under[done - 1]?.key ?? null;
    connected = true;
    travel.stopovers.push({
      key: stopover.key,
      name: stopover.name,
      lat: stopover.lat,
      lng: stopover.lng,
      afterBlock,
      entryIds: stopover.visits.filter((v) => v.date === date).map((v) => v.entryId),
    });
  });
  const lastHere = isHere(all.at(-1)!);
  if (lastHere && date === last.arriveDate && done === under.length && !passedBy)
    travel.rides.push(ride(all.length, done));
  return travel;
}

function isAt(lat: number | null, lng: number | null, name: string, at: Located & { name: string }) {
  const km = kmBetween({ lat, lng }, at);
  return km === null ? name.toLowerCase().includes(at.name.toLowerCase()) : km <= CITY_KM;
}

/** Where on a Travel Day a place is: at a Stopover (by index), near the city left or the one reached. */
export function whereOnDay(
  travel: DayTravel,
  entry: { id: string; idea: (Located & { destinationId?: string | null }) | null },
): { stopover: number } | "left" | "reached" | null {
  const known = travel.stopovers.findIndex((s) => s.entryIds.includes(entry.id));
  if (known >= 0) return { stopover: known };
  const { idea } = entry;
  if (!idea) return null;
  const { from, to } = travel;
  const at = { lat: idea.lat, lng: idea.lng, destinationId: idea.destinationId ?? null };
  if (to && at.destinationId === to.id) return "reached";
  if (from && at.destinationId === from.id) return "left";
  if (!positionOf(at)) return null;
  const km = (place: Located | null) => kmBetween(at, place) ?? Infinity;
  const ends = Math.min(km(from), km(to));
  const near = travel.stopovers
    .map((s, stopover) => ({ stopover, km: km(s) }))
    .filter((s) => s.km <= CITY_KM && s.km < ends)
    .sort((a, b) => a.km - b.km)[0];
  if (near) return { stopover: near.stopover };
  if (to && isInCity(at, to)) return "reached";
  if (from && isInCity(at, from)) return "left";
  if (ends === Infinity) return null;
  const nearer = km(from) < km(to) ? from : to;
  if (!nearer || !isWithinReach(at, nearer)) return null;
  return nearer === from ? "left" : "reached";
}
