import { schema } from "@travelog/domain/db";
import {
  chosenOptions,
  deriveDays,
  generateTodos,
  legModes,
  legRides,
  legRuns,
  nightsOf,
  runsStatus,
  shownPicture,
  sortStops,
} from "@travelog/domain/rules";
import type { MemberRole } from "@travelog/domain/schema";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Principal } from "../auth/principal.ts";
import { type Ctx, DomainError, must, notFound, type Q, recordSnapshot } from "./core.ts";
import type { In, TripCreate } from "./inputs.ts";
import { areasOf, outingsOf } from "./nearness.ts";
import { dayPictures, stopPictures } from "./pictures.ts";
import {
  allTripsSettings,
  ownOfDestination,
  ownOfTrip,
  tripSuggestion,
  wholeHome,
  withDestinationSettings,
  withTripSettings,
} from "./settings.ts";

/** The member's role, or a 404 for everyone else: a Trip you can't see doesn't exist for you. */
export function requireMember(q: Q, tripId: string, userId: string): MemberRole {
  const member = q
    .select({ role: schema.tripMember.role })
    .from(schema.tripMember)
    .where(and(eq(schema.tripMember.tripId, tripId), eq(schema.tripMember.userId, userId)))
    .get();
  if (!member) throw notFound("Trip");
  return member.role;
}

/** The Trip as it is stored: what it inherits is null. */
export function tripRow(q: Q, tripId: string) {
  return must(q.select().from(schema.trip).where(eq(schema.trip.id, tripId)).get(), "Trip");
}

/** The Trip with the settings that apply to it, its own or inherited. */
export function getTrip(q: Q, tripId: string) {
  return withTripSettings(tripRow(q, tripId), allTripsSettings(q));
}

export type Trip = ReturnType<typeof getTrip>;

export function listTrips(ctx: Ctx) {
  return ctx.db
    .select({
      id: schema.trip.id,
      name: schema.trip.name,
      startDate: schema.trip.startDate,
      endDate: schema.trip.endDate,
      role: schema.tripMember.role,
    })
    .from(schema.tripMember)
    .innerJoin(schema.trip, eq(schema.trip.id, schema.tripMember.tripId))
    .where(eq(schema.tripMember.userId, ctx.principal.userId))
    .orderBy(desc(schema.trip.startDate))
    .all();
}

/** The same Trips with the nights of their Stops and the beds for them, for the list of Trips. */
export function listTripsWithStops(ctx: Ctx) {
  const trips = listTrips(ctx);
  const ids = trips.map((t) => t.id);
  if (!ids.length) return [];
  const stops = ctx.db.select().from(schema.stop).where(inArray(schema.stop.tripId, ids)).all();
  const stays = ctx.db
    .select({
      stopId: schema.stay.stopId,
      checkInDate: schema.stay.checkInDate,
      checkOutDate: schema.stay.checkOutDate,
      bookingStatus: schema.stay.bookingStatus,
    })
    .from(schema.stay)
    .innerJoin(schema.stop, eq(schema.stop.id, schema.stay.stopId))
    .where(inArray(schema.stop.tripId, ids))
    .all();
  const own = new Map(
    ctx.db
      .select({ id: schema.trip.id, picture: schema.trip.picture })
      .from(schema.trip)
      .where(inArray(schema.trip.id, ids))
      .all()
      .map((t) => [t.id, t.picture]),
  );
  const destinations = ctx.db
    .select({
      id: schema.destination.id,
      name: schema.destination.name,
      picture: schema.destination.picture,
    })
    .from(schema.destination)
    .where(inArray(schema.destination.tripId, ids))
    .all();
  return trips.map((trip) => ({
    ...trip,
    /** Its own, or that of its first Stop with one. */
    picture: shownPicture(
      own.get(trip.id),
      stopPictures(sortStops(stops.filter((s) => s.tripId === trip.id)), destinations),
    ),
    stops: sortStops(stops.filter((s) => s.tripId === trip.id)).map(({ id, arriveDate, departDate }) => ({
      id,
      arriveDate,
      departDate,
      stays: stays.filter((s) => s.stopId === id),
    })),
  }));
}

/** The Trip's own fields as every member sees them; the Share link and ICS tokens are the Owner's. */
export function tripFields(trip: Trip) {
  return {
    id: trip.id,
    name: trip.name,
    startDate: trip.startDate,
    endDate: trip.endDate,
    homeName: trip.homeName,
    homeTimeZone: trip.homeTimeZone,
    dayStart: trip.dayStart,
    currency: trip.currency,
    totalsCurrency: trip.totalsCurrency,
    localNames: trip.localNames,
    reachKm: trip.reachKm,
    travelMode: trip.travelMode,
    notes: trip.notes,
  };
}

export function checkDates(start: string, end: string) {
  if (end < start) throw new DomainError("invalid", "The Trip can't end before it starts");
}

export function createTrip(ctx: Ctx, input: In<typeof TripCreate>) {
  checkDates(input.startDate, input.endDate);
  return ctx.db.transaction((tx) => {
    const values = wholeHome(input, () => allTripsSettings(tx));
    const trip = tx.insert(schema.trip).values(values).returning().get();
    recordSnapshot(tx, ctx, trip.id, "trip", "create", trip);
    tx.insert(schema.tripMember)
      .values({ tripId: trip.id, userId: ctx.principal.userId, role: "owner" })
      .run();
    return tripFields(getTrip(tx, trip.id));
  });
}

/**
 * Deletes the Trip with everything in it, history included: a new Trip that gets the same id (ids
 * may come from the client) starts with a clean history. Only the Owner may.
 */
export function deleteTrip(ctx: Ctx, tripId: string, role: MemberRole) {
  if (role !== "owner") throw new DomainError("forbidden", "Only the Owner can delete the Trip");
  ctx.db.transaction((tx) => {
    getTrip(tx, tripId);
    tx.delete(schema.trip).where(eq(schema.trip.id, tripId)).run();
    tx.delete(schema.change).where(eq(schema.change.tripId, tripId)).run();
  });
}

/**
 * Everything about the route of a Trip: small tables, loaded whole. Ideas and Day Plans are not part
 * of it. The Trip and its Destinations carry the settings that apply to them, so nothing that reads
 * a route has to know where a value comes from; `own` says what a Destination sets itself.
 */
export function loadRoute(q: Q, tripId: string) {
  const allTrips = allTripsSettings(q);
  const row = tripRow(q, tripId);
  const trip = withTripSettings(row, allTrips);
  const destinations = q
    .select()
    .from(schema.destination)
    .where(eq(schema.destination.tripId, tripId))
    .orderBy(asc(schema.destination.name))
    .all()
    .map((d) => ({
      ...withDestinationSettings(d, { allTrips, trip: ownOfTrip(row) }),
      own: ownOfDestination(d),
    }));
  const stops = sortStops(q.select().from(schema.stop).where(eq(schema.stop.tripId, tripId)).all());
  const stopIds = stops.map((s) => s.id);
  const stays = stopIds.length
    ? q
        .select()
        .from(schema.stay)
        .where(inArray(schema.stay.stopId, stopIds))
        .orderBy(asc(schema.stay.checkInDate))
        .all()
    : [];
  const legs = q.select().from(schema.leg).where(eq(schema.leg.tripId, tripId)).all();
  const legIds = legs.map((l) => l.id);
  const options = legIds.length
    ? q
        .select()
        .from(schema.legOption)
        .where(inArray(schema.legOption.legId, legIds))
        .orderBy(asc(schema.legOption.position))
        .all()
    : [];
  const optionIds = options.map((o) => o.id);
  const segments = optionIds.length
    ? q
        .select()
        .from(schema.segment)
        .where(inArray(schema.segment.legOptionId, optionIds))
        .orderBy(asc(schema.segment.position))
        .all()
    : [];
  /** The Stopovers set on the Legs; those that only follow from Visits are in `outingsOf`. */
  const stopovers = legIds.length
    ? q
        .select()
        .from(schema.legStopover)
        .where(inArray(schema.legStopover.legId, legIds))
        .orderBy(asc(schema.legStopover.position))
        .all()
    : [];
  return {
    trip,
    settings: { allTrips, trip: ownOfTrip(row) },
    destinations,
    stops,
    stays,
    legs: legs.map((leg) => ({ ...leg, optionIds: chosenOptions(leg, stopovers, options) })),
    stopovers,
    options,
    segments,
  };
}

export type Route = ReturnType<typeof loadRoute>;

/** The route's To-dos, including Day Plan entries the route no longer fits. */
export function routeTodos(
  q: Q,
  route: Route,
  areas = areasOf(q, route),
  stopovers = outingsOf(q, route, areas).byLeg,
) {
  const entries = q
    .select({
      id: schema.planEntry.id,
      date: schema.planEntry.date,
      note: schema.planEntry.note,
      kind: schema.planEntry.kind,
      dayTripFromId: schema.planEntry.dayTripFromId,
      ideaId: schema.idea.id,
      ideaName: schema.idea.name,
      destinationId: schema.idea.destinationId,
      lat: schema.idea.lat,
      lng: schema.idea.lng,
    })
    .from(schema.planEntry)
    .leftJoin(schema.idea, eq(schema.idea.id, schema.planEntry.ideaId))
    .where(eq(schema.planEntry.tripId, route.trip.id))
    .orderBy(asc(schema.planEntry.date), asc(schema.planEntry.position))
    .all();
  return generateTodos({
    trip: route.trip,
    stops: route.stops,
    destinationNames: new Map(route.destinations.map((d) => [d.id, d.name])),
    stays: route.stays,
    legs: route.legs,
    options: route.options,
    segments: route.segments,
    stopovers,
    stored: route.stopovers,
    today: new Date().toISOString().slice(0, 10),
    destinations: new Map(route.destinations.map((d) => [d.id, d])),
    entries: entries.map((e) => ({
      id: e.id,
      kind: e.kind,
      date: e.date,
      name: e.ideaName ?? `The note "${(e.note ?? "").slice(0, 40)}"`,
      destinationId: e.destinationId,
      lat: e.lat,
      lng: e.lng,
      area: (e.ideaId && areas.get(e.ideaId)) || null,
      dayTripFromId: e.dayTripFromId,
    })),
  });
}

export function routeDays(route: Route) {
  return deriveDays({
    startDate: route.trip.startDate,
    endDate: route.trip.endDate,
    stops: route.stops,
    legs: route.legs,
    segments: route.segments,
  });
}

/** The titles of the Days that have one, by date. */
export function dayTitles(q: Q, tripId: string): Map<string, string> {
  const rows = q
    .select({ date: schema.dayPlan.date, title: schema.dayPlan.title })
    .from(schema.dayPlan)
    .where(eq(schema.dayPlan.tripId, tripId))
    .all();
  return new Map(rows.flatMap(({ date, title }) => (title ? [[date, title] as const] : [])));
}

type Stopovers = ReturnType<typeof outingsOf>["byLeg"];

/**
 * A Leg as every screen shows it: its Stopovers, its rides with what is chosen for each, and all
 * that is chosen put together (one Leg Option for the whole Leg, or those of its rides in order).
 */
export function legView(
  route: Route,
  leg: Route["legs"][number],
  stopovers: Stopovers,
  shown: (option: Route["options"][number]) => boolean = () => true,
) {
  const own = stopovers.get(leg.id) ?? [];
  const options = route.options
    .filter((o) => o.legId === leg.id)
    .map((o) => ({ ...o, segments: route.segments.filter((sg) => sg.legOptionId === o.id) }));
  const visible = options.filter(shown);
  const runs = legRuns(leg, own, route.stopovers, visible);
  const chosen = runs.flatMap(({ option }) => option ?? []);
  const [first] = chosen;
  const { modes, tentative } = legModes(
    options,
    chosen.map((o) => o.id),
  );
  const titles = [...new Set(chosen.map((o) => o.title))];
  const priced = chosen.filter((o) => o.price !== null);
  const isOneCurrency = new Set(priced.map((o) => o.currency)).size === 1;
  const idOf = (key: string | null) => own.find((s) => s.key === key)?.id ?? null;
  return {
    stopovers: own,
    rides: legRides(leg, own, route.stopovers, visible).map((ride) => {
      if (ride.optionId) return { ...ride, modesTentative: false };
      // Nothing chosen: what there is for this ride, else what there is for the whole Leg.
      const forRide = options.filter(
        (o) =>
          (ride.from !== null || ride.to !== null) &&
          o.fromStopoverId === idOf(ride.from) &&
          o.toStopoverId === idOf(ride.to) &&
          (o.fromStopoverId !== null || o.toStopoverId !== null),
      );
      const whole = options.filter((o) => o.fromStopoverId === null && o.toStopoverId === null);
      return { ...ride, modes: legModes(forRide.length ? forRide : whole, []).modes, modesTentative: true };
    }),
    optionCount: options.length,
    modes,
    modesTentative: tentative,
    chosen: first
      ? {
          id: first.id,
          title: titles.join(" + "),
          mode: chosen.length === 1 ? first.mode : null,
          bookingStatus: runsStatus(runs)!,
          price: isOneCurrency ? priced.reduce((sum, o) => sum + o.price!, 0) : null,
          currency: isOneCurrency ? priced[0]!.currency : null,
          segments: chosen.flatMap((o) => o.segments),
        }
      : null,
  };
}

/**
 * The Trip at a glance, kept compact for a 51-night Trip: route, Stays and selected Leg Options in
 * summary, the derived Days and the generated To-dos. The Ideas are one list of their own, and the
 * Day Plan entries are loaded per Day.
 */
export function tripOverview(ctx: Ctx, tripId: string, role: MemberRole) {
  const route = loadRoute(ctx.db, tripId);
  const { trip } = route;
  const openTodos = ctx.db
    .select({ n: sql<number>`count(*)` })
    .from(schema.todo)
    .where(and(eq(schema.todo.tripId, tripId), isNull(schema.todo.doneAt)))
    .get();
  const visitsOn = new Map(
    ctx.db
      .select({ date: schema.planEntry.date, n: sql<number>`count(*)` })
      .from(schema.planEntry)
      .where(and(eq(schema.planEntry.tripId, tripId), eq(schema.planEntry.kind, "visit")))
      .groupBy(schema.planEntry.date)
      .all()
      .map((r) => [r.date, Number(r.n)]),
  );
  const titles = dayTitles(ctx.db, tripId);
  const pictures = dayPictures(ctx.db, tripId);
  const areas = areasOf(ctx.db, route);
  const stopovers = outingsOf(ctx.db, route, areas).byLeg;
  return {
    trip: {
      ...tripFields(trip),
      /** Its own, or that of its first Stop with one. */
      picture: shownPicture(trip.picture, stopPictures(route.stops, route.destinations)),
    },
    /** What all Trips and this one set themselves; the Trip above has the values that apply. */
    settings: route.settings,
    /** Local names and a currency to offer for a country new to the Trip, or null. */
    suggestion: tripSuggestion(route),
    role,
    destinations: route.destinations.map((d) => ({
      id: d.id,
      name: d.name,
      localName: d.localName,
      localNameHidden: d.localNameHidden,
      lang: d.lang,
      countryCode: d.countryCode,
      lat: d.lat,
      lng: d.lng,
      timeZone: d.timeZone,
      reachKm: d.reachKm,
      currency: d.currency,
      travelMode: d.travelMode,
      picture: d.picture,
      own: d.own,
    })),
    stops: route.stops.map((s, i) => ({
      id: s.id,
      number: i + 1,
      destinationId: s.destinationId,
      arriveDate: s.arriveDate,
      departDate: s.departDate,
      nights: nightsOf(s).length,
      stays: route.stays
        .filter((st) => st.stopId === s.id)
        .map((st) => ({
          id: st.id,
          name: st.name,
          bookingStatus: st.bookingStatus,
          checkInDate: st.checkInDate,
          checkOutDate: st.checkOutDate,
          lat: st.lat,
          lng: st.lng,
        })),
    })),
    legs: route.legs.map((leg) => {
      const view = legView(route, leg, stopovers);
      const selected = view.chosen;
      return {
        id: leg.id,
        fromStopId: leg.fromStopId,
        toStopId: leg.toStopId,
        /** Markdown; shown with the Leg and on its Travel Day, also offline. */
        notes: leg.notes,
        /**
         * The places it goes through between its two Stops, in order: set on it (`given`), or
         * following from the Visits of the Travel Day.
         */
        stopovers: view.stopovers.map(({ visits, ...stopover }) => ({
          ...stopover,
          visits: visits.map((v) => ({ entryId: v.entryId, ideaId: v.id, name: v.name, date: v.date })),
        })),
        /** One more than it has Stopovers, in order, each with what is chosen for it. */
        rides: view.rides,
        optionCount: view.optionCount,
        /** The selected Leg Option's modes; without one, the modes its Leg Options show (tentative). */
        modes: view.modes,
        modesTentative: view.modesTentative,
        /** What is chosen for the whole Leg, or for its rides put together. */
        selected: selected
          ? {
              id: selected.id,
              title: selected.title,
              mode: selected.mode,
              bookingStatus: selected.bookingStatus,
              price: selected.price,
              currency: selected.currency,
              segments: selected.segments.map((sg) => ({
                id: sg.id,
                mode: sg.mode,
                carrier: sg.carrier,
                number: sg.number,
                fromName: sg.fromName,
                fromCode: sg.fromCode,
                fromLat: sg.fromLat,
                fromLng: sg.fromLng,
                toName: sg.toName,
                toCode: sg.toCode,
                toLat: sg.toLat,
                toLng: sg.toLng,
                departDate: sg.departDate,
                departTime: sg.departTime,
                departTz: sg.departTz,
                arriveDate: sg.arriveDate,
                arriveTime: sg.arriveTime,
                arriveTz: sg.arriveTz,
                stopoverDestinationId: sg.stopoverDestinationId,
              })),
            }
          : null,
      };
    }),
    days: routeDays(route).map(({ date, dayNumber, stopIds, isTravelDay, isHome }) => ({
      date,
      dayNumber,
      title: titles.get(date) ?? null,
      /** Its own, or that of its first Visit with one. */
      picture: pictures.get(date) ?? null,
      stopIds,
      isTravelDay,
      isHome,
      /** How many Visits its Day Plan has. */
      visits: visitsOn.get(date) ?? 0,
    })),
    todos: routeTodos(ctx.db, route, areas, stopovers),
    openManualTodos: Number(openTodos?.n ?? 0),
  };
}

/**
 * The plain history of changes, newest first: with `by`, only those that principal made; with
 * `before` (a change id), only those older than it, for the next page.
 */
export function listChanges(
  ctx: Ctx,
  tripId: string,
  limit: number,
  options: { by?: Principal; before?: string } = {},
) {
  const { by, before } = options;
  const filters = [eq(schema.change.tripId, tripId)];
  if (by) {
    filters.push(
      eq(schema.change.actorType, by.kind),
      eq(schema.change.actorId, by.userId),
      eq(schema.change.actorName, by.name),
    );
  }
  if (before) {
    const from = ctx.db
      .select({ n: sql<number>`rowid` })
      .from(schema.change)
      .where(and(eq(schema.change.tripId, tripId), eq(schema.change.id, before)))
      .get();
    if (!from) throw notFound("Change");
    filters.push(sql`rowid < ${from.n}`);
  }
  return ctx.db
    .select()
    .from(schema.change)
    .where(and(...filters))
    .orderBy(desc(sql`rowid`))
    .limit(limit)
    .all();
}
