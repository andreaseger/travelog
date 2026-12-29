import { schema } from "@travelog/domain/db";
import {
  buildDayPlan,
  dayBlocks,
  dayTravel,
  type LatLng,
  onRoute,
  placeKey,
  placesInOrder,
  type RouteLookup,
  type TravelModes,
  travelSegments,
} from "@travelog/domain/rules";
import type { HopMode } from "@travelog/domain/schema";
import { and, asc, eq, getColumns, gte } from "drizzle-orm";
import { type Ctx, DomainError, deleteRow, insertRow, must, notFound, patchRow, type Q } from "./core.ts";
import { type Idea, ownIdea, patchIdea } from "./idea-rows.ts";
import { getIdea } from "./ideas.ts";
import type { DaySettings, EntryCreate, EntryPatch, In } from "./inputs.ts";
import { withHours } from "./place-hours.ts";
import { getDestination } from "./route.ts";
import { outingsOf } from "./nearness.ts";
import { currencyFor, visitDestination, withCurrency } from "./settings.ts";
import { alignStopovers } from "./stopovers.ts";
import { getTrip, loadRoute, type Route, routeDays } from "./trips.ts";
import { undoable } from "./undo.ts";

/** Travel times are kept this long (ADR 0005): good enough to plan with, and asked for once. */
export const ROUTE_CACHE_DAYS = 365;

/** A Hop with no fresh cached route: what to ask the routes provider for. */
export type RouteMiss = { fromKey: string; toKey: string; from: LatLng; to: LatLng; mode: HopMode };

export function checkDate(q: Q, tripId: string, date: string) {
  const trip = getTrip(q, tripId);
  if (date < trip.startDate || date > trip.endDate) throw notFound("Day");
  return trip;
}

function getEntry(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.planEntry)
    .where(and(eq(schema.planEntry.id, id), eq(schema.planEntry.tripId, tripId)))
    .get();
  return must(row, "Day Plan entry");
}

function entriesOf(q: Q, tripId: string, date: string) {
  return q
    .select()
    .from(schema.planEntry)
    .where(and(eq(schema.planEntry.tripId, tripId), eq(schema.planEntry.date, date)))
    .orderBy(asc(schema.planEntry.position))
    .all();
}

function cachedRoutes(q: Q, onMiss?: (miss: RouteMiss) => void): RouteLookup {
  const since = new Date(Date.now() - ROUTE_CACHE_DAYS * 86_400_000).toISOString();
  return (from, to, mode) => {
    const fromKey = placeKey(from);
    const toKey = placeKey(to);
    if (!fromKey || !toKey || from.lat == null || from.lng == null || to.lat == null || to.lng == null) {
      return null;
    }
    const row = q
      .select()
      .from(schema.routeCache)
      .where(
        and(
          eq(schema.routeCache.fromKey, fromKey),
          eq(schema.routeCache.toKey, toKey),
          eq(schema.routeCache.mode, mode),
          gte(schema.routeCache.fetchedAt, since),
        ),
      )
      .get();
    if (row) return { mode: row.mode, minutes: row.minutes, meters: row.meters, source: row.source };
    onMiss?.({
      fromKey,
      toKey,
      from: { lat: from.lat, lng: from.lng },
      to: { lat: to.lat, lng: to.lng },
      mode,
    });
    return null;
  };
}

/** The rides and Stopovers of a day between two Stops. */
const travelOn = (q: Q, route: Route, date: string) =>
  dayTravel({
    ...route,
    date,
    legs: route.legs.filter(onRoute(route.stops)),
    stored: route.stopovers,
    stopovers: outingsOf(q, route).byLeg,
  });

/** How to get around on a day: what each Destination says, and elsewhere the day's Stop or the Trip. */
function travelModesOn(route: Route, date: string): TravelModes {
  const day = route.destinations.find((d) => d.id === visitDestination(route, date, null));
  return {
    destinations: route.destinations.map(({ id, lat, lng, reachKm, travelMode }) => ({
      id,
      lat,
      lng,
      reachKm,
      travelMode,
    })),
    elsewhere: (day ?? route.trip).travelMode,
  };
}

/**
 * One Day Plan: the derived blocks and the entries (with their Ideas) in order, each with its Hop
 * and estimated times, plus warnings and the day's travel totals.
 */
export function getDayPlan(
  ctx: Pick<Ctx, "db">,
  tripId: string,
  date: string,
  options: { onRouteMiss?: (miss: RouteMiss) => void } = {},
) {
  checkDate(ctx.db, tripId, date);
  const route = loadRoute(ctx.db, tripId);
  const day = routeDays(route).find((d) => d.date === date)!;
  const settings = ctx.db
    .select()
    .from(schema.dayPlan)
    .where(and(eq(schema.dayPlan.tripId, tripId), eq(schema.dayPlan.date, date)))
    .get();
  const rows = ctx.db
    .select({ entry: schema.planEntry, idea: getColumns(schema.idea) })
    .from(schema.planEntry)
    .leftJoin(schema.idea, eq(schema.idea.id, schema.planEntry.ideaId))
    .where(and(eq(schema.planEntry.tripId, tripId), eq(schema.planEntry.date, date)))
    .all();
  const travel = travelOn(ctx.db, route, date);
  const ideas = new Map(
    withHours(
      ctx.db,
      route.trip,
      rows.flatMap((row) => row.idea ?? []),
    ).map((idea) => [idea.id, idea]),
  );
  const travelModes = travelModesOn(route, date);
  const cityOf = new Map(route.stops.map((s) => [s.id, s.destinationId]));
  const plan = buildDayPlan({
    date,
    tripDayStart: route.trip.dayStart,
    dayStartOverride: settings?.startTime,
    dayEnd: settings?.endTime,
    // A Stay belongs to its Stop's Destination, whichever is closest.
    stays: route.stays.map((stay) => ({ ...stay, destinationId: cityOf.get(stay.stopId) ?? null })),
    selectedSegments: travelSegments(route),
    travel,
    entries: rows.map(({ entry, idea }) => ({ ...entry, idea: (idea && ideas.get(idea.id)) ?? null })),
    travelModes,
    lookupRoute: cachedRoutes(ctx.db, options.onRouteMiss),
  });
  return {
    ...day,
    settings: {
      title: settings?.title ?? null,
      startTime: settings?.startTime ?? null,
      endTime: settings?.endTime ?? null,
      notes: settings?.notes ?? "",
    },
    /** What puts the entries in place between two Stops, to work the day out again without the server. */
    travel,
    /** What gives a Hop its mode, for the same. */
    travelModes,
    ...plan,
  };
}

export function updateDaySettings(ctx: Ctx, tripId: string, date: string, input: In<typeof DaySettings>) {
  // An emptied field is no title.
  const patch = input.title === "" ? { ...input, title: null } : input;
  return ctx.db.transaction((tx) => {
    checkDate(tx, tripId, date);
    const existing = tx
      .select()
      .from(schema.dayPlan)
      .where(and(eq(schema.dayPlan.tripId, tripId), eq(schema.dayPlan.date, date)))
      .get();
    if (!existing) return insertRow(tx, ctx, tripId, "dayPlan", schema.dayPlan, { ...patch, tripId, date });
    return patchRow(tx, ctx, tripId, "dayPlan", schema.dayPlan, existing, patch);
  });
}

/** The currency a new price of an entry gets: that of the place it is at. */
function entryCurrency(q: Q, tripId: string, entry: { date: string; ideaId: string | null }) {
  const idea = entry.ideaId ? getIdea(q, tripId, entry.ideaId) : null;
  return currencyFor(q, tripId, visitDestination(loadRoute(q, tripId), entry.date, idea));
}

/** Adds a Visit or note at the end of the day, or on a Travel Day where it is on the way. */
export function addEntry(ctx: Ctx, tripId: string, date: string, input: In<typeof EntryCreate>) {
  return ctx.db.transaction((tx) => {
    checkDate(tx, tripId, date);
    let idea: Idea | null = null;
    if (input.kind === "visit") {
      idea = ownIdea(tx, ctx, tripId, input.ideaId);
      // Planned, it isn't hidden any more.
      if (idea.hiddenAt) patchIdea(tx, ctx, tripId, idea, { hiddenAt: null });
      if (input.dayTripFromId) getDestination(tx, tripId, input.dayTripFromId);
    }
    const position = entriesOf(tx, tripId, date).length;
    const ideaId = idea?.id ?? null;
    const values = withCurrency({ ...input, ...(ideaId ? { ideaId } : {}) }, null, () =>
      entryCurrency(tx, tripId, { date, ideaId }),
    );
    return insertRow(tx, ctx, tripId, "planEntry", schema.planEntry, { ...values, tripId, date, position });
  });
}

/** Changes an entry, including marking a Visit done or skipped. */
export function updateEntry(ctx: Ctx, tripId: string, id: string, patch: In<typeof EntryPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getEntry(tx, tripId, id);
    const values = withCurrency(patch, before, () => entryCurrency(tx, tripId, before));
    return patchRow(tx, ctx, tripId, "planEntry", schema.planEntry, before, values);
  });
}

/** Removes a Visit from the day; the Idea stays in the Trip. */
export function deleteEntry(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => {
    const entry = getEntry(tx, tripId, id);
    deleteRow(tx, ctx, tripId, "planEntry", schema.planEntry, entry);
    renumber(tx, ctx, tripId, entriesOf(tx, tripId, entry.date));
  });
}

/** Closes the gaps in a day's order. */
export function renumberDay(q: Q, ctx: Ctx, tripId: string, date: string) {
  renumber(q, ctx, tripId, entriesOf(q, tripId, date));
}

/** Entries by id, in the order given; every one must be in the Trip. */
const getEntries = (q: Q, tripId: string, ids: string[]) =>
  [...new Set(ids)].map((id) => getEntry(q, tripId, id));

/** Takes Visits and notes off their days, all or none; the Ideas stay in the Trip. */
export function removeEntries(ctx: Ctx, tripId: string, ids: string[]) {
  if (!ctx.principal.canDelete) throw new DomainError("forbidden", "Deleting is not allowed");
  return undoable(ctx, (tx, ctx) => {
    const entries = getEntries(tx, tripId, ids);
    for (const entry of entries) deleteRow(tx, ctx, tripId, "planEntry", schema.planEntry, entry);
    for (const date of new Set(entries.map((e) => e.date))) renumberDay(tx, ctx, tripId, date);
    return { removed: entries.length };
  });
}

/** Moves entries to the end of one day, in the order given, all or none. */
export function moveEntries(ctx: Ctx, tripId: string, ids: string[], date: string) {
  return undoable(ctx, (tx, ctx) => {
    checkDate(tx, tripId, date);
    const entries = getEntries(tx, tripId, ids).filter((e) => e.date !== date);
    let position = entriesOf(tx, tripId, date).length;
    for (const entry of entries) {
      patchRow(tx, ctx, tripId, "planEntry", schema.planEntry, entry, {
        date,
        position: position++,
        afterBlock: null,
      });
    }
    for (const from of new Set(entries.map((e) => e.date))) renumberDay(tx, ctx, tripId, from);
    return { moved: entries.length };
  });
}

/**
 * "It's a day trip from Osaka": accepts Visits beyond the reach of a Destination, so they are no
 * Conflict on the days the route is there. Null takes that back.
 */
export function acceptDayTrip(ctx: Ctx, tripId: string, ids: string[], fromDestinationId: string | null) {
  return undoable(ctx, (tx, ctx) => {
    if (fromDestinationId) getDestination(tx, tripId, fromDestinationId);
    const visits = getEntries(tx, tripId, ids).filter((e) => e.kind === "visit");
    for (const entry of visits) {
      patchRow(tx, ctx, tripId, "planEntry", schema.planEntry, entry, { dayTripFromId: fromDestinationId });
    }
    return { accepted: visits.length };
  });
}

function renumber(q: Q, ctx: Ctx, tripId: string, entries: (typeof schema.planEntry.$inferSelect)[]) {
  entries.forEach((e, position) => patchRow(q, ctx, tripId, "planEntry", schema.planEntry, e, { position }));
}

/**
 * New order of a day. `ids` lists every entry of the date once, and may include the keys of the
 * derived blocks ("checkOut", "segment:<id>", …) to say which entries go before or after them.
 * Blocks themselves keep their time order.
 */
export function reorderDay(ctx: Ctx, tripId: string, date: string, ids: string[]) {
  ctx.db.transaction((tx) => {
    checkDate(tx, tripId, date);
    const entries = entriesOf(tx, tripId, date);
    const route = loadRoute(tx, tripId);
    const travel = travelOn(tx, route, date);
    const blocks = dayBlocks(date, route.stays, travelSegments(route), travel?.rides);
    const blockKeys = new Set(blocks.map((b) => b.key));
    const ideas = new Map(
      tx
        .select()
        .from(schema.idea)
        .where(eq(schema.idea.tripId, tripId))
        .all()
        .map((idea) => [idea.id, idea]),
    );
    const byId = new Map(entries.map((e) => [e.id, e]));
    const listed = ids.filter((id) => byId.has(id));
    const unknown = ids.filter((id) => !byId.has(id) && !blockKeys.has(id) && !id.startsWith("ride:"));
    if (unknown.length > 0 || listed.length !== entries.length || new Set(listed).size !== listed.length) {
      throw new DomainError("invalid", "The order must list every entry of the day exactly once");
    }
    const sendsBlocks = ids.some((id) => blockKeys.has(id));
    const placed = entries.map((e) => ({ ...e, idea: (e.ideaId && ideas.get(e.ideaId)) || null }));
    const places = placesInOrder(ids, blocks, placed, travel);
    listed.forEach((id, position) => {
      patchRow(tx, ctx, tripId, "planEntry", schema.planEntry, byId.get(id)!, {
        position,
        ...(sendsBlocks ? { afterBlock: places.get(id) } : {}),
      });
    });
    alignStopovers(tx, ctx, tripId, date);
  });
  return getDayPlan(ctx, tripId, date);
}

/** Moves an entry to the end of another day; it keeps its Anchor, and both days' times recompute. */
export function moveEntry(ctx: Ctx, tripId: string, id: string, date: string) {
  return ctx.db.transaction((tx) => {
    checkDate(tx, tripId, date);
    const entry = getEntry(tx, tripId, id);
    if (entry.date === date) return entry;
    const position = entriesOf(tx, tripId, date).length;
    const moved = patchRow(tx, ctx, tripId, "planEntry", schema.planEntry, entry, {
      date,
      position,
      afterBlock: null,
    });
    renumber(tx, ctx, tripId, entriesOf(tx, tripId, entry.date));
    return moved;
  });
}
