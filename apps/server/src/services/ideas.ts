import { type Db, schema } from "@travelog/domain/db";
import { areaOnRoute, dayNumberOf, ideasAround, isWithinReach } from "@travelog/domain/rules";
import { and, asc, desc, eq, gte, isNotNull, lt, lte, ne, sql } from "drizzle-orm";
import { type Ctx, must, type Q } from "./core.ts";
import {
  deleteIdeaRows,
  deleteVisits,
  findIdea,
  type Idea,
  insertIdea,
  isOnlyHere,
  ownIdea,
  patchIdea,
} from "./idea-rows.ts";
import type { IdeaCreate, IdeaPatch, In } from "./inputs.ts";
import { areasOf, cityAt, stopsNear, tripIdeas } from "./nearness.ts";
import { withHours } from "./place-hours.ts";
import { getDestination, getStop, readDestination } from "./route.ts";
import { getTrip, loadRoute } from "./trips.ts";
import { undoable, undoChanges } from "./undo.ts";

export const getIdea = (q: Q, tripId: string, id: string) => must(findIdea(q, tripId, id), "Idea");

/**
 * Every Idea the Trip shows (`tripIdeas`), with the listed city it goes by (for naming areas) and its Visit badges
 * (the Days it is scheduled on). What is near a Stop follows from it with the nearness rules.
 */
export function listIdeas(ctx: Ctx, tripId: string, { everywhere = false } = {}) {
  const route = loadRoute(ctx.db, tripId);
  const { trip } = route;
  const visits = new Map<string, { entryId: string; date: string; status: string; position: number }[]>();
  const rows = ctx.db
    .select({
      entryId: schema.planEntry.id,
      ideaId: schema.planEntry.ideaId,
      date: schema.planEntry.date,
      status: schema.planEntry.status,
      position: schema.planEntry.position,
    })
    .from(schema.planEntry)
    .where(and(eq(schema.planEntry.tripId, tripId), eq(schema.planEntry.kind, "visit")))
    .orderBy(asc(schema.planEntry.date), asc(schema.planEntry.position))
    .all();
  for (const { ideaId, ...visit } of rows) {
    if (ideaId) visits.set(ideaId, [...(visits.get(ideaId) ?? []), visit]);
  }
  const ideas = tripIdeas(ctx.db, route, { everywhere });
  const before = visitedOn(ctx, tripId);
  return withHours(ctx.db, trip, ideas).map((idea) => ({
    ...idea,
    city: cityAt(idea),
    /** The last Trip that is over on which it was visited. */
    visited: before.get(idea.spotId) ?? null,
    visits: (visits.get(idea.id) ?? []).map((v) => ({
      entryId: v.entryId,
      date: v.date,
      dayNumber: dayNumberOf(trip, v.date),
      status: v.status as (typeof rows)[number]["status"],
      /** Its place in that Day Plan, so a list of a day's Visits can keep their order. */
      position: v.position,
    })),
  }));
}

/**
 * Where the user has been before: by spot, the last finished Trip with a Visit there that wasn't
 * skipped. A Trip that isn't over says nothing, however much of it is planned or done.
 */
export function visitedOn(ctx: Ctx, exceptTripId?: string) {
  const { trip, tripMember, planEntry, tripIdea } = schema;
  const rows = ctx.db
    .select({ spotId: tripIdea.spotId, tripId: trip.id, tripName: trip.name, date: planEntry.date })
    .from(planEntry)
    .innerJoin(tripIdea, eq(tripIdea.id, planEntry.ideaId))
    .innerJoin(trip, eq(trip.id, planEntry.tripId))
    .innerJoin(tripMember, eq(tripMember.tripId, trip.id))
    .where(
      and(
        eq(tripMember.userId, ctx.principal.userId),
        lt(trip.endDate, new Date().toISOString().slice(0, 10)),
        ne(planEntry.status, "skipped"),
        exceptTripId ? ne(trip.id, exceptTripId) : undefined,
      ),
    )
    .orderBy(asc(planEntry.date))
    .all();
  return new Map(rows.map(({ spotId, ...visit }) => [spotId!, visit]));
}

/** An Idea just written, with what those of the list have, so the app can show it without asking again. */
export function shownIdea(ctx: Ctx, idea: Idea) {
  const [shown] = withHours(ctx.db, getTrip(ctx.db, idea.tripId), [idea]);
  return {
    ...shown!,
    city: cityAt(idea),
    visited: visitedOn(ctx, idea.tripId).get(idea.spotId) ?? null,
  };
}

/** An Idea as an agent reads it: with its area and what that is to the route, and its opening hours in words. */
type Told = ReturnType<typeof listIdeas>[number];
const told = ({
  tripId: _t,
  spotId: _s,
  hiddenAt: _h,
  city: _c,
  coordsFetchedAt: _f,
  hours,
  ...idea
}: Told) => ({
  ...idea,
  openingHours: hours?.text ?? null,
});

/** The Ideas of the Trip by area, each area with what it is to the route; those without a place last. */
export function ideasByArea(ctx: Ctx, tripId: string, scope?: { everywhere?: boolean }) {
  const route = loadRoute(ctx.db, tripId);
  const areas = areasOf(ctx.db, route, scope);
  const stops = stopsNear(route);
  const groups = new Map<
    string,
    { area: string; destinationId: string | null; place: unknown; ideas: unknown[] }
  >();
  const withoutPlace: unknown[] = [];
  for (const idea of listIdeas(ctx, tripId, scope)) {
    const area = areas.get(idea.id);
    if (!area) {
      withoutPlace.push(told(idea));
      continue;
    }
    const group = groups.get(area.key);
    if (group) group.ideas.push(told(idea));
    else
      groups.set(area.key, {
        area: area.name,
        destinationId: area.destinationId,
        place: areaOnRoute(area, stops),
        ideas: [told(idea)],
      });
  }
  return { areas: [...groups.values()], withoutPlace };
}

/** A Stop's Ideas, as its view shows them: in the city, near it by distance, and on the way to the next. */
export function ideasAroundStop(ctx: Ctx, tripId: string, stopId: string) {
  getStop(ctx.db, tripId, stopId);
  const route = loadRoute(ctx.db, tripId);
  const stops = stopsNear(route);
  const index = stops.findIndex((s) => s.id === stopId);
  const { destination, flies } = stops[index]!;
  const { city, near, onTheWay } = ideasAround({
    destination,
    next: flies ? null : (stops[index + 1]?.destination ?? null),
    ideas: listIdeas(ctx, tripId),
    areas: areasOf(ctx.db, route),
  });
  const group = (groups: typeof near) =>
    groups.map(({ area, km, ideas }) => ({ area: area.name, km: Math.round(km), ideas: ideas.map(told) }));
  return {
    destinationId: destination.id,
    reachKm: destination.reachKm,
    inCity: city.map(told),
    near: group(near),
    onTheWay: group(onTheWay),
  };
}

/** The place refs of the Ideas in and near a Destination, and of those visited from it. */
export function placeRefsNear(q: Q, tripId: string, destinationId: string): string[] {
  const destination = readDestination(q, tripId, destinationId);
  const visited = q
    .select({ id: schema.planEntry.ideaId })
    .from(schema.stop)
    .innerJoin(
      schema.planEntry,
      and(
        eq(schema.planEntry.tripId, schema.stop.tripId),
        gte(schema.planEntry.date, schema.stop.arriveDate),
        lte(schema.planEntry.date, schema.stop.departDate),
      ),
    )
    .where(eq(schema.stop.destinationId, destinationId))
    .all();
  const ids = new Set(visited.map((v) => v.id));
  const refs = tripIdeas(q, loadRoute(q, tripId)).flatMap((idea) =>
    idea.placeRef && (ids.has(idea.id) || isWithinReach(idea, destination)) ? [idea.placeRef] : [],
  );
  return [...new Set(refs)];
}

export function createIdea(ctx: Ctx, tripId: string, input: In<typeof IdeaCreate>) {
  return ctx.db.transaction((tx) => {
    getTrip(tx, tripId);
    if (input.destinationId) getDestination(tx, tripId, input.destinationId);
    return insertIdea(tx, ctx, tripId, input);
  });
}

/**
 * Keeping an Idea with a Destination, or no longer, is a patch of `destinationId`; hiding it on the
 * Trip is one of `hidden`, which takes its Visits off their days.
 */
export function updateIdea(ctx: Ctx, tripId: string, id: string, { hidden, ...patch }: In<typeof IdeaPatch>) {
  return ctx.db.transaction((tx) => {
    const before = ownIdea(tx, ctx, tripId, id);
    if (patch.destinationId) getDestination(tx, tripId, patch.destinationId);
    if (hidden) deleteVisits(tx, ctx, tripId, before.id);
    const hiddenAt = hidden ? (before.hiddenAt ?? new Date().toISOString()) : null;
    return patchIdea(tx, ctx, tripId, before, { ...patch, ...(hidden === undefined ? {} : { hiddenAt }) });
  });
}

/** Hides an Idea on the Trip, so that undoing it brings its Visits back too. */
export const hideIdea = (ctx: Ctx, tripId: string, id: string) =>
  undoable(ctx, (tx, ctx) => {
    const idea = ownIdea(tx, ctx, tripId, id);
    deleteVisits(tx, ctx, tripId, idea.id);
    patchIdea(tx, ctx, tripId, idea, { hiddenAt: new Date().toISOString() });
    return {};
  });

/** The Ideas hidden on the Trip, by name. */
export const hiddenIdeas = (ctx: Ctx, tripId: string) =>
  ctx.db
    .select()
    .from(schema.idea)
    .where(and(eq(schema.idea.tripId, tripId), isNotNull(schema.idea.hiddenAt)))
    .orderBy(asc(schema.idea.name))
    .all();

/** The change that brought an Idea back from hidden, unless it was added since, or never hidden. */
function shownAgainBy(q: Q, tripId: string, ideaId: string) {
  const { change } = schema;
  const last = q
    .select()
    .from(change)
    .where(and(eq(change.tripId, tripId), eq(change.entity, "idea"), eq(change.entityId, ideaId)))
    .orderBy(desc(sql`rowid`))
    .all()
    .find((c) => c.action === "create" || c.fields?.hiddenAt);
  return last?.action === "update" && last.fields?.hiddenAt?.[1] === null ? last.id : null;
}

/**
 * Deletes an Idea and its Visits from the Trip. One that nothing else needs is gone for good; one
 * that is there without this Trip, or on another, is hidden here instead. `takeBack` undoes adding
 * it: the Trip has nothing to say about it any more, and it shows again where it is near; one that
 * adding only brought back from hidden is hidden again, with everything that is known about it.
 */
export function deleteIdea(ctx: Ctx, tripId: string, id: string, { takeBack = false } = {}) {
  ctx.db.transaction((tx) => {
    const idea = ownIdea(tx, ctx, tripId, id);
    const shown = takeBack && shownAgainBy(tx, tripId, idea.id);
    if (shown) {
      deleteVisits(tx, ctx, tripId, idea.id);
      return undoChanges({ ...ctx, db: tx as Q as Db }, tripId, [shown]);
    }
    if (takeBack || isOnlyHere(tx, idea)) return deleteIdeaRows(tx, ctx, tripId, idea);
    deleteVisits(tx, ctx, tripId, idea.id);
    patchIdea(tx, ctx, tripId, idea, { hiddenAt: new Date().toISOString() });
  });
}
