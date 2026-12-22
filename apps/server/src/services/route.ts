import { schema } from "@travelog/domain/db";
import {
  defaultOptionTitle,
  legChanges,
  moveDays,
  moveTrip,
  reorderStops,
  resizeStop,
  setStopDates,
  shiftDates,
  sortStops,
  zonedToUtc,
} from "@travelog/domain/rules";
import type { SegmentMode } from "@travelog/domain/schema";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { type Ctx, DomainError, deleteRow, insertRow, must, patchRow, type Q } from "./core.ts";
import type {
  DestinationCreate,
  DestinationPatch,
  In,
  LegCreate,
  LegOptionBooking,
  LegOptionCreate,
  LegOptionPatch,
  LegPatch,
  SegmentCreate,
  SegmentPatch,
  StayCreate,
  StayPatch,
  StopCreate,
  StopDates,
  StopPatch,
  StopResize,
  TripPatch,
} from "./inputs.ts";
import { checkDates, getTrip, loadRoute, type Route, routeDays, routeTodos, tripFields } from "./trips.ts";
import { undoable } from "./undo.ts";
import { timeZoneAt } from "../integrations/timezone.ts";

// Loaders: each finds a row only inside the given Trip, so an id from another Trip is a 404.

export function getDestination(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.destination)
    .where(and(eq(schema.destination.id, id), eq(schema.destination.tripId, tripId)))
    .get();
  return must(row, "Destination");
}

export function getStop(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.stop)
    .where(and(eq(schema.stop.id, id), eq(schema.stop.tripId, tripId)))
    .get();
  return must(row, "Stop");
}

export function getStay(q: Q, tripId: string, id: string) {
  const row = q
    .select({ stay: schema.stay })
    .from(schema.stay)
    .innerJoin(schema.stop, eq(schema.stop.id, schema.stay.stopId))
    .where(and(eq(schema.stay.id, id), eq(schema.stop.tripId, tripId)))
    .get();
  return must(row, "Stay").stay;
}

function getLeg(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.leg)
    .where(and(eq(schema.leg.id, id), eq(schema.leg.tripId, tripId)))
    .get();
  return must(row, "Leg");
}

function getOption(q: Q, tripId: string, id: string) {
  const row = q
    .select({ option: schema.legOption })
    .from(schema.legOption)
    .innerJoin(schema.leg, eq(schema.leg.id, schema.legOption.legId))
    .where(and(eq(schema.legOption.id, id), eq(schema.leg.tripId, tripId)))
    .get();
  return must(row, "Leg Option").option;
}

function getSegment(q: Q, tripId: string, id: string) {
  const row = q
    .select({ segment: schema.segment })
    .from(schema.segment)
    .innerJoin(schema.legOption, eq(schema.legOption.id, schema.segment.legOptionId))
    .innerJoin(schema.leg, eq(schema.leg.id, schema.legOption.legId))
    .where(and(eq(schema.segment.id, id), eq(schema.leg.tripId, tripId)))
    .get();
  return must(row, "Segment").segment;
}

const invalid = (message: string) => new DomainError("invalid", message);

function checkRange(from: string, to: string, what: string) {
  if (to <= from) throw invalid(`${what} must end after it starts`);
}

/** Days come from the Trip's dates, so a Stop outside them would have no Days. */
function checkInTrip(q: Q, tripId: string, arriveDate: string, departDate: string) {
  const trip = getTrip(q, tripId);
  if (arriveDate < trip.startDate || departDate > trip.endDate) {
    throw invalid(
      `A Stop must be within the Trip's dates (${trip.startDate} to ${trip.endDate}); change the Trip's dates first`,
    );
  }
}

/** The given zone, else the one at the coordinates (looked up offline). */
function zoneOf(
  zone: string | undefined,
  lat: number | null | undefined,
  lng: number | null | undefined,
  what: string,
) {
  const found = zone ?? (lat != null && lng != null ? timeZoneAt(lat, lng) : null);
  if (!found) throw invalid(`${what} needs a time zone or coordinates`);
  return found;
}

/** A Segment with both zones filled in from its hubs' coordinates where they were left out. */
function withZones<T extends In<typeof SegmentPatch>>(s: T) {
  return {
    ...s,
    departTz: zoneOf(s.departTz, s.fromLat, s.fromLng, "The departure"),
    arriveTz: zoneOf(s.arriveTz, s.toLat, s.toLng, "The arrival"),
  };
}

/** A new Segment of a Leg Option: zones filled in, and the Leg Option's mode unless it has its own. */
function newSegment<T extends In<typeof SegmentPatch>>(s: T, optionMode: SegmentMode | null | undefined) {
  const mode = s.mode ?? optionMode;
  if (!mode) throw invalid("A Segment needs a mode (its Leg Option has none to take)");
  return { ...withZones(s), mode };
}

// Deletes that would cascade in the database first delete and record every child row, so the
// history keeps everything that was added (decision 39).

type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];

/** Deletes an Idea with its Visits. */
export function deleteIdeaRows(q: Q, ctx: Ctx, tripId: string, idea: Row<typeof schema.idea>) {
  const visits = q.select().from(schema.planEntry).where(eq(schema.planEntry.ideaId, idea.id)).all();
  for (const visit of visits) deleteRow(q, ctx, tripId, "planEntry", schema.planEntry, visit);
  deleteRow(q, ctx, tripId, "idea", schema.idea, idea);
}

/** Deletes a Leg Option with its Segments. */
function deleteOptionRows(q: Q, ctx: Ctx, tripId: string, option: Row<typeof schema.legOption>) {
  const segments = q.select().from(schema.segment).where(eq(schema.segment.legOptionId, option.id)).all();
  for (const segment of segments) deleteRow(q, ctx, tripId, "segment", schema.segment, segment);
  deleteRow(q, ctx, tripId, "legOption", schema.legOption, option);
}

/** Deletes a Leg with its Leg Options and their Segments. */
function deleteLegRows(q: Q, ctx: Ctx, tripId: string, leg: Row<typeof schema.leg>) {
  const options = q.select().from(schema.legOption).where(eq(schema.legOption.legId, leg.id)).all();
  for (const option of options) deleteOptionRows(q, ctx, tripId, option);
  deleteRow(q, ctx, tripId, "leg", schema.leg, leg);
}

// Destinations

export function getDestinationDetail(ctx: Ctx, tripId: string, id: string) {
  const destination = getDestination(ctx.db, tripId, id);
  const dayTrips = ctx.db
    .select({ id: schema.destination.id, name: schema.destination.name })
    .from(schema.destination)
    .where(and(eq(schema.destination.tripId, tripId), eq(schema.destination.baseDestinationId, id)))
    .all();
  const dayTripDates = ctx.db
    .select({ id: schema.dayTrip.id, date: schema.dayTrip.date })
    .from(schema.dayTrip)
    .where(eq(schema.dayTrip.destinationId, id))
    .orderBy(asc(schema.dayTrip.date))
    .all();
  return { ...destination, dayTrips, dayTripDates };
}

function checkBase(q: Q, tripId: string, id: string | undefined, baseId: string | null | undefined) {
  if (!baseId) return;
  if (baseId === id) throw invalid("A Destination can't be its own base");
  getDestination(q, tripId, baseId);
}

/** When a Destination's coordinates came from its place provider: now, for a ref with coordinates. */
const fetchedAt = (d: { placeRef?: string | null; lat?: number | null; lng?: number | null }) =>
  d.placeRef && d.lat != null && d.lng != null ? new Date().toISOString() : null;

export function createDestination(ctx: Ctx, tripId: string, input: In<typeof DestinationCreate>) {
  return ctx.db.transaction((tx) => {
    checkBase(tx, tripId, input.id, input.baseDestinationId);
    const timeZone = zoneOf(input.timeZone, input.lat, input.lng, "A Destination");
    return insertRow(tx, ctx, tripId, "destination", schema.destination, {
      ...input,
      timeZone,
      tripId,
      coordsFetchedAt: fetchedAt(input),
    });
  });
}

export function updateDestination(ctx: Ctx, tripId: string, id: string, patch: In<typeof DestinationPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getDestination(tx, tripId, id);
    checkBase(tx, tripId, id, patch.baseDestinationId);
    const located = "placeRef" in patch || "lat" in patch || "lng" in patch;
    const changes = located ? { ...patch, coordsFetchedAt: fetchedAt({ ...before, ...patch }) } : patch;
    return patchRow(tx, ctx, tripId, "destination", schema.destination, before, changes);
  });
}

/**
 * Refused while a Stop is at the Destination. Its Ideas and their Visits go with it; Day Trips and
 * Stopovers pointing at it are unlinked.
 */
export function deleteDestination(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => {
    const destination = getDestination(tx, tripId, id);
    const stop = tx.select().from(schema.stop).where(eq(schema.stop.destinationId, id)).get();
    if (stop) throw new DomainError("conflict", "Remove the Stops at this Destination first");
    const dayTrips = tx
      .select()
      .from(schema.destination)
      .where(and(eq(schema.destination.tripId, tripId), eq(schema.destination.baseDestinationId, id)))
      .all();
    for (const d of dayTrips) {
      patchRow(tx, ctx, tripId, "destination", schema.destination, d, { baseDestinationId: null });
    }
    const stopovers = tx
      .select({ segment: schema.segment })
      .from(schema.segment)
      .innerJoin(schema.legOption, eq(schema.legOption.id, schema.segment.legOptionId))
      .innerJoin(schema.leg, eq(schema.leg.id, schema.legOption.legId))
      .where(and(eq(schema.leg.tripId, tripId), eq(schema.segment.stopoverDestinationId, id)))
      .all();
    for (const { segment } of stopovers) {
      patchRow(tx, ctx, tripId, "segment", schema.segment, segment, { stopoverDestinationId: null });
    }
    const marked = tx.select().from(schema.dayTrip).where(eq(schema.dayTrip.destinationId, id)).all();
    for (const row of marked) deleteRow(tx, ctx, tripId, "dayTrip", schema.dayTrip, row);
    const ideas = tx.select().from(schema.idea).where(eq(schema.idea.destinationId, id)).all();
    for (const idea of ideas) deleteIdeaRows(tx, ctx, tripId, idea);
    deleteRow(tx, ctx, tripId, "destination", schema.destination, destination);
  });
}

// Stops

/**
 * One Stop in full: its Destination, Stays, the Legs that arrive and leave with all their Leg Options
 * and Segments, its Days, and the generated To-dos that concern it.
 */
export function getStopDetail(ctx: Ctx, tripId: string, id: string) {
  const route = loadRoute(ctx.db, tripId);
  const index = route.stops.findIndex((s) => s.id === id);
  const stop = must(route.stops[index], "Stop");
  const legOf = (legId: string | undefined) => (legId ? getLegDetail(ctx, tripId, legId) : null);
  const stays = route.stays.filter((s) => s.stopId === id);
  const arriving = route.legs.find((l) => l.toStopId === id);
  const departing = route.legs.find((l) => l.fromStopId === id);
  const related = new Set([id, ...stays.map((s) => s.id), arriving?.id, departing?.id]);
  return {
    ...stop,
    number: index + 1,
    destination: route.destinations.find((d) => d.id === stop.destinationId)!,
    stays,
    arrivingLeg: legOf(arriving?.id),
    departingLeg: legOf(departing?.id),
    days: routeDays(route)
      .filter((d) => d.stopIds.includes(id))
      .map(({ date, dayNumber, isTravelDay }) => ({ date, dayNumber, isTravelDay })),
    todos: routeTodos(ctx.db, route).filter((t) => related.has(t.link.id)),
  };
}

function stopsOf(q: Q, tripId: string) {
  return sortStops(q.select().from(schema.stop).where(eq(schema.stop.tripId, tripId)).all());
}

/** Renumbers Stops 0..n in the given order, recording only the ones that moved. */
function renumber(q: Q, ctx: Ctx, tripId: string, stops: (typeof schema.stop.$inferSelect)[]) {
  stops.forEach((stop, position) => patchRow(q, ctx, tripId, "stop", schema.stop, stop, { position }));
}

/**
 * Which of the given Legs hold nothing: no Leg Option, no notes, no To-do written about them. Such
 * a Leg can go without losing anything that was added (decision 39).
 */
function emptyLegs(q: Q, tripId: string, legs: Row<typeof schema.leg>[]): Set<string> {
  const ids = legs.filter((l) => l.notes === "").map((l) => l.id);
  if (ids.length === 0) return new Set();
  const used = new Set([
    ...q
      .select({ id: schema.legOption.legId })
      .from(schema.legOption)
      .where(inArray(schema.legOption.legId, ids))
      .all()
      .map((o) => o.id),
    ...q
      .select({ id: schema.todo.linkId })
      .from(schema.todo)
      .where(and(eq(schema.todo.tripId, tripId), eq(schema.todo.linkType, "leg")))
      .all()
      .map((t) => t.id),
  ]);
  return new Set(ids.filter((id) => !used.has(id)));
}

/**
 * Keeps a Leg between every pair of neighbours on the route, Home included (see `legChanges`): runs
 * in the transaction of every change to which Stops are neighbours, so a Trip from before this rule
 * gets its missing Legs the next time its route changes. Adding and removing are in the history.
 */
function syncLegs(q: Q, ctx: Ctx, tripId: string) {
  const legs = q.select().from(schema.leg).where(eq(schema.leg.tripId, tripId)).all();
  const empty = emptyLegs(q, tripId, legs);
  const { add, remove } = legChanges({ stops: stopsOf(q, tripId), legs, isEmpty: (l) => empty.has(l.id) });
  for (const leg of legs.filter((l) => remove.includes(l.id))) {
    deleteRow(q, ctx, tripId, "leg", schema.leg, leg);
  }
  for (const pair of add) insertRow(q, ctx, tripId, "leg", schema.leg, { ...pair, tripId });
}

export function createStop(ctx: Ctx, tripId: string, input: In<typeof StopCreate>) {
  checkRange(input.arriveDate, input.departDate, "A Stop");
  return ctx.db.transaction((tx) => {
    getDestination(tx, tripId, input.destinationId);
    checkInTrip(tx, tripId, input.arriveDate, input.departDate);
    const stops = stopsOf(tx, tripId);
    const position = Math.min(input.position ?? stops.length, stops.length);
    for (const later of stops.slice(position)) {
      patchRow(tx, ctx, tripId, "stop", schema.stop, later, { position: later.position + 1 });
    }
    const { position: _ignored, ...values } = input;
    const stop = insertRow(tx, ctx, tripId, "stop", schema.stop, { ...values, tripId, position });
    syncLegs(tx, ctx, tripId);
    return stop;
  });
}

export function updateStop(ctx: Ctx, tripId: string, id: string, patch: In<typeof StopPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getStop(tx, tripId, id);
    if (patch.destinationId) getDestination(tx, tripId, patch.destinationId);
    const arriveDate = patch.arriveDate ?? before.arriveDate;
    const departDate = patch.departDate ?? before.departDate;
    checkRange(arriveDate, departDate, "A Stop");
    checkInTrip(tx, tripId, arriveDate, departDate);
    return patchRow(tx, ctx, tripId, "stop", schema.stop, before, patch);
  });
}

/** A Stop with a booked Stay or Leg can't go: the error says which bookings to cancel or move first. */
function refuseBooked(q: Q, tripId: string, stopId: string) {
  const route = loadRoute(q, tripId);
  const name = (id: string | null) =>
    id === null
      ? route.trip.homeName
      : (route.destinations.find((d) => d.id === route.stops.find((s) => s.id === id)?.destinationId)?.name ??
        "?");
  const stays = route.stays.filter((s) => s.stopId === stopId && s.bookingStatus === "booked");
  const legs = route.legs.filter(
    (l) =>
      (l.fromStopId === stopId || l.toStopId === stopId) &&
      route.options.some((o) => o.legId === l.id && o.bookingStatus === "booked"),
  );
  const booked = [
    ...stays.map((s) => `the Stay ${s.name}`),
    ...legs.map((l) => `the Leg ${name(l.fromStopId)} → ${name(l.toStopId)}`),
  ];
  if (booked.length === 0) return;
  throw new DomainError(
    "conflict",
    `${name(stopId)} has bookings: ${booked.join(", ")}. Cancel them or move them to another Stop first.`,
  );
}

/**
 * Deletes a Stop with its Stays, and the Legs to and from it (they no longer connect anything); its
 * neighbours get a Leg between them. Refused while a Stay or Leg of it is booked, so no booking is
 * lost.
 */
export function deleteStop(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => {
    const stop = getStop(tx, tripId, id);
    refuseBooked(tx, tripId, id);
    const legs = tx
      .select()
      .from(schema.leg)
      .where(
        and(eq(schema.leg.tripId, tripId), or(eq(schema.leg.fromStopId, id), eq(schema.leg.toStopId, id))),
      )
      .all();
    for (const leg of legs) deleteLegRows(tx, ctx, tripId, leg);
    const stays = tx.select().from(schema.stay).where(eq(schema.stay.stopId, id)).all();
    for (const stay of stays) deleteRow(tx, ctx, tripId, "stay", schema.stay, stay);
    deleteRow(tx, ctx, tripId, "stop", schema.stop, stop);
    renumber(tx, ctx, tripId, stopsOf(tx, tripId));
    syncLegs(tx, ctx, tripId);
  });
}

export function applyStopChanges(
  q: Q,
  ctx: Ctx,
  tripId: string,
  route: ReturnType<typeof loadRoute>,
  changes: {
    stops: ({ id: string } & Partial<typeof schema.stop.$inferInsert>)[];
    stays: ({ id: string } & Partial<typeof schema.stay.$inferInsert>)[];
    segments?: ({ id: string } & Partial<typeof schema.segment.$inferInsert>)[];
  },
) {
  for (const { id, ...patch } of changes.stops) {
    patchRow(
      q,
      ctx,
      tripId,
      "stop",
      schema.stop,
      route.stops.find((s) => s.id === id)!,
      patch,
    );
  }
  for (const { id, ...patch } of changes.stays) {
    patchRow(
      q,
      ctx,
      tripId,
      "stay",
      schema.stay,
      route.stays.find((s) => s.id === id)!,
      patch,
    );
  }
  for (const { id, ...patch } of changes.segments ?? []) {
    patchRow(
      q,
      ctx,
      tripId,
      "segment",
      schema.segment,
      route.segments.find((s) => s.id === id)!,
      patch,
    );
  }
}

/**
 * Moves the Visits, notes, Day Trips and day settings of the Stops that moved along with them (see
 * `moveDays`), or of every date when `moved` is a number of days the whole Trip moves. Nothing is
 * deleted: entries that land on the same date keep the order of their old dates, and two days'
 * settings that land on one date are merged.
 */
export function moveDayPlans(
  q: Q,
  ctx: Ctx,
  tripId: string,
  before: Route["stops"],
  moved: { id: string; arriveDate: string; departDate: string }[] | number,
) {
  const entries = q.select().from(schema.planEntry).where(eq(schema.planEntry.tripId, tripId)).all();
  const days = q.select().from(schema.dayPlan).where(eq(schema.dayPlan.tripId, tripId)).all();
  const trips = q.select().from(schema.dayTrip).where(eq(schema.dayTrip.tripId, tripId)).all();
  const dates = [...entries, ...days, ...trips].map((row) => row.date);
  const moves =
    typeof moved === "number"
      ? shiftDates(dates, moved)
      : moveDays(before, new Map(moved.map((s) => [s.id, s])), dates);
  if (moves.size === 0) return;
  const to = (date: string) => moves.get(date) ?? date;
  const byOldDate = <T extends { date: string }>(a: T, b: T) => a.date.localeCompare(b.date);

  const landing = new Set(entries.filter((e) => moves.has(e.date)).map((e) => to(e.date)));
  const positions = new Map<string, number>();
  const affected = entries
    .filter((e) => landing.has(to(e.date)))
    .sort((a, b) => byOldDate(a, b) || a.position - b.position);
  for (const entry of affected) {
    const date = to(entry.date);
    const position = positions.get(date) ?? 0;
    positions.set(date, position + 1);
    patchRow(q, ctx, tripId, "planEntry", schema.planEntry, entry, { date, position });
  }

  // One row per date: the moving rows step aside first, so two days can swap.
  const moving = days.filter((d) => moves.has(d.date)).sort(byOldDate);
  for (const day of moving) {
    q.update(schema.dayPlan)
      .set({ date: `moving:${day.id}` })
      .where(eq(schema.dayPlan.id, day.id))
      .run();
  }
  const taken = new Map(days.filter((d) => !moves.has(d.date)).map((d) => [d.date, d]));
  for (const day of moving) {
    const date = to(day.date);
    const there = taken.get(date);
    if (!there) {
      taken.set(date, patchRow(q, ctx, tripId, "dayPlan", schema.dayPlan, day, { date }));
      continue;
    }
    taken.set(
      date,
      patchRow(q, ctx, tripId, "dayPlan", schema.dayPlan, there, {
        startTime: there.startTime ?? day.startTime,
        endTime: there.endTime ?? day.endTime,
        notes: [there.notes, day.notes].filter(Boolean).join("\n\n"),
      }),
    );
    deleteRow(q, ctx, tripId, "dayPlan", schema.dayPlan, day);
  }

  // One Day Trip per date and Destination: the same dance.
  const movingTrips = trips.filter((t) => moves.has(t.date)).sort(byOldDate);
  for (const { id } of movingTrips) {
    q.update(schema.dayTrip)
      .set({ date: `moving:${id}` })
      .where(eq(schema.dayTrip.id, id))
      .run();
  }
  const key = (date: string, destinationId: string) => `${date} ${destinationId}`;
  const marked = new Set(trips.filter((t) => !moves.has(t.date)).map((t) => key(t.date, t.destinationId)));
  for (const row of movingTrips) {
    const date = to(row.date);
    if (marked.has(key(date, row.destinationId))) {
      deleteRow(q, ctx, tripId, "dayTrip", schema.dayTrip, row);
    } else {
      marked.add(key(date, row.destinationId));
      patchRow(q, ctx, tripId, "dayTrip", schema.dayTrip, row, { date });
    }
  }
}

/** New order of the whole route; each Stop keeps its nights (see `reorderStops`). */
export function reorderTripStops(ctx: Ctx, tripId: string, ids: string[]) {
  return ctx.db.transaction((tx) => {
    const route = loadRoute(tx, tripId);
    const result = reorderStops({ stops: route.stops, stays: route.stays, orderedIds: ids });
    if (!result.ok) throw invalid(result.error);
    applyStopChanges(tx, ctx, tripId, route, result);
    moveDayPlans(tx, ctx, tripId, route.stops, result.stops);
    syncLegs(tx, ctx, tripId);
    return stopsOf(tx, tripId);
  });
}

/**
 * Changes a Stop's nights within the Trip's dates, which stay as they are; booked Stays and Legs
 * never move (see `resizeStop`).
 */
export function resizeTripStop(ctx: Ctx, tripId: string, id: string, input: In<typeof StopResize>) {
  return ctx.db.transaction((tx) => {
    const route = loadRoute(tx, tripId);
    getStop(tx, tripId, id);
    const result = resizeStop({
      ...route,
      destinationNames: new Map(route.destinations.map((d) => [d.id, d.name])),
      stopId: id,
      nights: input.nights,
      mode: input.mode,
    });
    if (!result.ok) throw invalid(result.error);
    applyStopChanges(tx, ctx, tripId, route, result);
    moveDayPlans(tx, ctx, tripId, route.stops, result.stops);
    syncLegs(tx, ctx, tripId);
    return { stops: stopsOf(tx, tripId) };
  });
}

/** Gives Stops the dates their bookings ask for (see `setStopDates`); can be undone as one. */
export function setTripStopDates(ctx: Ctx, tripId: string, input: In<typeof StopDates>) {
  return undoable(ctx, (tx, ctx) => {
    const route = loadRoute(tx, tripId);
    const result = setStopDates({
      ...route,
      destinationNames: new Map(route.destinations.map((d) => [d.id, d.name])),
      dates: input.stops,
    });
    if (!result.ok) throw invalid(result.error);
    applyStopChanges(tx, ctx, tripId, route, result);
    moveDayPlans(tx, ctx, tripId, route.stops, result.stops);
    return { stops: stopsOf(tx, tripId) };
  });
}

// The Trip's dates

/**
 * Changes the Trip's name, dates or settings. Its dates change only here, never through a Stop.
 * With `moveEverything` and a new start, everything in the Trip moves by as many days, booked
 * Stays and Legs excepted (see `moveTrip`), and the end with it unless a new one is given. Without
 * it the Stops stay where they are, and dates that would leave any of them out are refused.
 */
export function updateTrip(ctx: Ctx, tripId: string, input: In<typeof TripPatch>) {
  const { moveEverything, ...patch } = input;
  return ctx.db.transaction((tx) => {
    const route = loadRoute(tx, tripId);
    const before = route.trip;
    if (moveEverything && patch.startDate && patch.startDate !== before.startDate) {
      const result = moveTrip({
        ...route,
        destinationNames: new Map(route.destinations.map((d) => [d.id, d.name])),
        startDate: patch.startDate,
        endDate: patch.endDate,
      });
      if (!result.ok) throw invalid(result.error);
      applyStopChanges(tx, ctx, tripId, route, result);
      moveDayPlans(tx, ctx, tripId, route.stops, result.days);
      const changes = { ...patch, startDate: result.startDate, endDate: result.endDate };
      return tripFields(patchRow(tx, ctx, tripId, "trip", schema.trip, before, changes));
    }
    const startDate = patch.startDate ?? before.startDate;
    const endDate = patch.endDate ?? before.endDate;
    checkDates(startDate, endDate);
    const first = route.stops.map((s) => s.arriveDate).sort()[0];
    const last = route.stops
      .map((s) => s.departDate)
      .sort()
      .at(-1);
    if (first && last && (first < startDate || last > endDate)) {
      throw invalid(
        `The Stops run from ${first} to ${last}, so the Trip must start by ${first} and end on ${last} or later. Move or shorten the Stops first.`,
      );
    }
    return tripFields(patchRow(tx, ctx, tripId, "trip", schema.trip, before, patch));
  });
}

// Stays

/** When a Stay's coordinates came from its place ref (see `withStayPlace`). */
type CoordsStamp = { coordsFetchedAt?: string | null };

export function createStay(
  ctx: Ctx,
  tripId: string,
  stopId: string,
  input: In<typeof StayCreate> & CoordsStamp,
) {
  checkRange(input.checkInDate, input.checkOutDate, "A Stay");
  return ctx.db.transaction((tx) => {
    getStop(tx, tripId, stopId);
    return insertRow(tx, ctx, tripId, "stay", schema.stay, { ...input, stopId });
  });
}

export function updateStay(ctx: Ctx, tripId: string, id: string, patch: In<typeof StayPatch> & CoordsStamp) {
  return ctx.db.transaction((tx) => {
    const before = getStay(tx, tripId, id);
    checkRange(patch.checkInDate ?? before.checkInDate, patch.checkOutDate ?? before.checkOutDate, "A Stay");
    return patchRow(tx, ctx, tripId, "stay", schema.stay, before, patch);
  });
}

export function deleteStay(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => deleteRow(tx, ctx, tripId, "stay", schema.stay, getStay(tx, tripId, id)));
}

// Legs, Leg Options and Segments

function checkLegEnds(q: Q, tripId: string, from: string | null, to: string | null) {
  if (from === null && to === null) throw invalid("A Leg needs at least one Stop");
  if (from === to) throw invalid("A Leg must connect two different Stops");
  if (from) getStop(q, tripId, from);
  if (to) getStop(q, tripId, to);
}

/**
 * One Leg per pair of Stops. The route already made an empty one for every pair of neighbours: a
 * Leg created or moved onto the pair takes its place. A Leg there that holds anything refuses.
 */
function makeRoomForLeg(
  q: Q,
  ctx: Ctx,
  tripId: string,
  from: string | null,
  to: string | null,
  legId?: string,
) {
  const there = q
    .select()
    .from(schema.leg)
    .where(eq(schema.leg.tripId, tripId))
    .all()
    .filter((l) => l.fromStopId === from && l.toStopId === to && l.id !== legId);
  const empty = emptyLegs(q, tripId, there);
  const kept = there.find((l) => !empty.has(l.id));
  if (kept) {
    throw new DomainError(
      "conflict",
      `These Stops already have a Leg (${kept.id}): add Leg Options to it instead`,
    );
  }
  for (const leg of there) deleteRow(q, ctx, tripId, "leg", schema.leg, leg);
}

export function getLegDetail(ctx: Ctx, tripId: string, id: string) {
  const leg = getLeg(ctx.db, tripId, id);
  const options = ctx.db
    .select()
    .from(schema.legOption)
    .where(eq(schema.legOption.legId, id))
    .orderBy(asc(schema.legOption.position))
    .all();
  const segments = options.length
    ? ctx.db
        .select()
        .from(schema.segment)
        .where(
          inArray(
            schema.segment.legOptionId,
            options.map((o) => o.id),
          ),
        )
        .orderBy(asc(schema.segment.position))
        .all()
    : [];
  return {
    ...leg,
    options: options.map((o) => ({
      ...o,
      selected: o.id === leg.selectedOptionId,
      segments: segments.filter((s) => s.legOptionId === o.id),
    })),
  };
}

export function createLeg(ctx: Ctx, tripId: string, input: In<typeof LegCreate>) {
  return ctx.db.transaction((tx) => {
    checkLegEnds(tx, tripId, input.fromStopId, input.toStopId);
    makeRoomForLeg(tx, ctx, tripId, input.fromStopId, input.toStopId);
    return insertRow(tx, ctx, tripId, "leg", schema.leg, { ...input, tripId });
  });
}

export function updateLeg(ctx: Ctx, tripId: string, id: string, patch: In<typeof LegPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getLeg(tx, tripId, id);
    const from = patch.fromStopId === undefined ? before.fromStopId : patch.fromStopId;
    const to = patch.toStopId === undefined ? before.toStopId : patch.toStopId;
    checkLegEnds(tx, tripId, from, to);
    makeRoomForLeg(tx, ctx, tripId, from, to, id);
    return patchRow(tx, ctx, tripId, "leg", schema.leg, before, patch);
  });
}

export function deleteLeg(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => deleteLegRows(tx, ctx, tripId, getLeg(tx, tripId, id)));
}

function checkSegment(
  q: Q,
  tripId: string,
  s: {
    departDate: string;
    departTime: string;
    departTz: string;
    arriveDate: string;
    arriveTime: string;
    arriveTz: string;
    stopoverDestinationId?: string | null;
  },
) {
  // Local times in two zones: only the instants tell which comes first.
  if (
    zonedToUtc(s.arriveDate, s.arriveTime, s.arriveTz) < zonedToUtc(s.departDate, s.departTime, s.departTz)
  ) {
    throw invalid("A Segment can't arrive before it departs");
  }
  if (s.stopoverDestinationId) getDestination(q, tripId, s.stopoverDestinationId);
}

export function createLegOption(ctx: Ctx, tripId: string, legId: string, input: In<typeof LegOptionCreate>) {
  return ctx.db.transaction((tx) => {
    const leg = getLeg(tx, tripId, legId);
    const { segments: inputSegments = [], select, title, ...values } = input;
    const segments = inputSegments.map((s) => newSegment(s, values.mode));
    const fallback = defaultOptionTitle({ mode: values.mode ?? null, segments });
    if (!title && !fallback) throw invalid("A Leg Option needs a title or a mode");
    const count = tx.select().from(schema.legOption).where(eq(schema.legOption.legId, legId)).all().length;
    const option = insertRow(tx, ctx, tripId, "legOption", schema.legOption, {
      ...values,
      title: title ?? fallback!,
      titleCustom: !!title,
      legId,
      position: count,
    });
    segments.forEach((segment, position) => {
      checkSegment(tx, tripId, segment);
      insertRow(tx, ctx, tripId, "segment", schema.segment, {
        ...segment,
        legOptionId: option.id,
        position,
      });
    });
    if (select || !leg.selectedOptionId) {
      patchRow(tx, ctx, tripId, "leg", schema.leg, leg, { selectedOptionId: option.id });
    }
    return option;
  });
}

/**
 * Changes a Leg Option. A title nobody gave follows the mode (and, without one, the Segments'
 * modes): "Train" becomes "Ferry". A given title stays until it is set back to null.
 */
export function updateLegOption(ctx: Ctx, tripId: string, id: string, patch: In<typeof LegOptionPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getOption(tx, tripId, id);
    const { title, ...rest } = patch;
    const mode = rest.mode === undefined ? before.mode : rest.mode;
    if (title === null && !defaultOptionTitle({ mode, segments: segmentModes(tx, id) }))
      throw invalid("A Leg Option needs a title or a mode");
    const option = patchRow(tx, ctx, tripId, "legOption", schema.legOption, before, {
      ...rest,
      ...(title !== undefined && { titleCustom: title !== null }),
      ...(title && { title }),
    });
    return followMode(tx, ctx, tripId, option);
  });
}

function segmentModes(q: Q, optionId: string) {
  return q
    .select({ mode: schema.segment.mode })
    .from(schema.segment)
    .where(eq(schema.segment.legOptionId, optionId))
    .orderBy(asc(schema.segment.position))
    .all();
}

/**
 * Gives a Leg Option without a title of its own the name of its modes, after they changed. With
 * no mode left to name, it keeps the title it had.
 */
function followMode(q: Q, ctx: Ctx, tripId: string, option: Row<typeof schema.legOption>) {
  if (option.titleCustom) return option;
  const title = defaultOptionTitle({ mode: option.mode, segments: segmentModes(q, option.id) });
  return title ? patchRow(q, ctx, tripId, "legOption", schema.legOption, option, { title }) : option;
}

export function selectLegOption(ctx: Ctx, tripId: string, id: string) {
  return ctx.db.transaction((tx) => {
    const option = getOption(tx, tripId, id);
    const leg = getLeg(tx, tripId, option.legId);
    return patchRow(tx, ctx, tripId, "leg", schema.leg, leg, { selectedOptionId: option.id });
  });
}

/** Deleting the selected option leaves the Leg without a selection (a generated To-do). */
export function deleteLegOption(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => {
    const option = getOption(tx, tripId, id);
    const leg = getLeg(tx, tripId, option.legId);
    if (leg.selectedOptionId === id) {
      patchRow(tx, ctx, tripId, "leg", schema.leg, leg, { selectedOptionId: null });
    }
    deleteOptionRows(tx, ctx, tripId, option);
  });
}

export function createSegment(ctx: Ctx, tripId: string, optionId: string, input: In<typeof SegmentCreate>) {
  return ctx.db.transaction((tx) => {
    const option = getOption(tx, tripId, optionId);
    const zoned = newSegment(input, option.mode);
    checkSegment(tx, tripId, zoned);
    const count = segmentModes(tx, optionId).length;
    const segment = insertRow(tx, ctx, tripId, "segment", schema.segment, {
      ...zoned,
      legOptionId: optionId,
      position: input.position ?? count,
    });
    followMode(tx, ctx, tripId, option);
    return segment;
  });
}

export function updateSegment(ctx: Ctx, tripId: string, id: string, patch: In<typeof SegmentPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getSegment(tx, tripId, id);
    checkSegment(tx, tripId, { ...before, ...patch });
    const segment = patchRow(tx, ctx, tripId, "segment", schema.segment, before, patch);
    if (segment.mode !== before.mode) followMode(tx, ctx, tripId, getOption(tx, tripId, segment.legOptionId));
    return segment;
  });
}

export function deleteSegment(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => {
    const segment = getSegment(tx, tripId, id);
    deleteRow(tx, ctx, tripId, "segment", schema.segment, segment);
    followMode(tx, ctx, tripId, getOption(tx, tripId, segment.legOptionId));
  });
}

/** Where a Leg starts or ends: its Stop's Destination, or Home. */
function legEnd(q: Q, tripId: string, stopId: string | null) {
  if (stopId) {
    const destination = getDestination(q, tripId, getStop(q, tripId, stopId).destinationId);
    return { name: destination.name, tz: destination.timeZone, lat: destination.lat, lng: destination.lng };
  }
  const trip = getTrip(q, tripId);
  return { name: trip.homeName, tz: trip.homeTimeZone, lat: null, lng: null };
}

/**
 * The booking of a Leg Option that is one ride: creates its Segment (by the Leg Option's mode,
 * from the Leg's first Stop to its second, in their time zones) or changes the one it has, and
 * marks it booked or not. A Leg Option of several Segments is changed Segment by Segment.
 */
export function bookLegOption(ctx: Ctx, tripId: string, id: string, input: In<typeof LegOptionBooking>) {
  return ctx.db.transaction((tx) => {
    let option = getOption(tx, tripId, id);
    const { booked, ...fields } = input;
    const segments = tx.select().from(schema.segment).where(eq(schema.segment.legOptionId, id)).all();
    if (segments.length > 1)
      throw invalid(`This Leg Option has ${segments.length} Segments: change them one by one`);
    const [before] = segments;
    let segment;
    if (before) {
      checkSegment(tx, tripId, { ...before, ...fields });
      segment = patchRow(tx, ctx, tripId, "segment", schema.segment, before, fields);
    } else {
      if (!option.mode) throw invalid("Pick the Leg Option's mode first");
      const leg = getLeg(tx, tripId, option.legId);
      const from = legEnd(tx, tripId, leg.fromStopId);
      const to = legEnd(tx, tripId, leg.toStopId);
      const values = {
        ...fields,
        mode: option.mode,
        fromName: from.name,
        fromLat: from.lat,
        fromLng: from.lng,
        departTz: from.tz,
        toName: to.name,
        toLat: to.lat,
        toLng: to.lng,
        arriveTz: to.tz,
      };
      checkSegment(tx, tripId, values);
      segment = insertRow(tx, ctx, tripId, "segment", schema.segment, {
        ...values,
        legOptionId: id,
        position: 0,
      });
    }
    const bookingStatus =
      booked === true ? "booked" : booked === false && option.bookingStatus === "booked" ? "planned" : null;
    if (bookingStatus)
      option = patchRow(tx, ctx, tripId, "legOption", schema.legOption, option, { bookingStatus });
    return { ...option, segments: [segment] };
  });
}
