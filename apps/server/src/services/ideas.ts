import { schema } from "@travelog/domain/db";
import { areaOnRoute, dayNumberOf, ideasAround, isWithinReach } from "@travelog/domain/rules";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { type Ctx, insertRow, must, patchRow, type Q } from "./core.ts";
import type { IdeaCreate, IdeaPatch, In } from "./inputs.ts";
import { areasOf, cityAt, stopsNear } from "./nearness.ts";
import { withHours } from "./place-hours.ts";
import { deleteIdeaRows, getDestination, getStop, readDestination } from "./route.ts";
import { getTrip, loadRoute } from "./trips.ts";

export function getIdea(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.idea)
    .where(and(eq(schema.idea.id, id), eq(schema.idea.tripId, tripId)))
    .get();
  return must(row, "Idea");
}

/**
 * Every Idea of the Trip, with the listed city it goes by (for naming areas) and its Visit badges
 * (the Days it is scheduled on). What is near a Stop follows from it with the nearness rules.
 */
export function listIdeas(ctx: Ctx, tripId: string) {
  const trip = getTrip(ctx.db, tripId);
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
  const ideas = ctx.db
    .select()
    .from(schema.idea)
    .where(eq(schema.idea.tripId, tripId))
    .orderBy(asc(schema.idea.name))
    .all();
  return withHours(ctx.db, trip, ideas).map((idea) => ({
    ...idea,
    city: cityAt(idea),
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

/** An Idea just written, with what those of the list have, so the app can show it without asking again. */
export function shownIdea(ctx: Ctx, idea: typeof schema.idea.$inferSelect) {
  const [shown] = withHours(ctx.db, getTrip(ctx.db, idea.tripId), [idea]);
  return { ...shown!, city: cityAt(idea) };
}

/** An Idea as an agent reads it: with its area and what that is to the route, and its opening hours in words. */
type Told = ReturnType<typeof listIdeas>[number];
const told = ({ tripId: _t, city: _c, coordsFetchedAt: _f, hours, ...idea }: Told) => ({
  ...idea,
  openingHours: hours?.text ?? null,
});

/** The Ideas of the Trip by area, each area with what it is to the route; those without a place last. */
export function ideasByArea(ctx: Ctx, tripId: string) {
  const route = loadRoute(ctx.db, tripId);
  const areas = areasOf(ctx.db, route);
  const stops = stopsNear(route);
  const groups = new Map<
    string,
    { area: string; destinationId: string | null; place: unknown; ideas: unknown[] }
  >();
  const withoutPlace: unknown[] = [];
  for (const idea of listIdeas(ctx, tripId)) {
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
  const refs = q
    .select()
    .from(schema.idea)
    .where(eq(schema.idea.tripId, tripId))
    .all()
    .flatMap((idea) =>
      idea.placeRef && (ids.has(idea.id) || isWithinReach(idea, destination)) ? [idea.placeRef] : [],
    );
  return [...new Set(refs)];
}

export function createIdea(ctx: Ctx, tripId: string, input: In<typeof IdeaCreate>) {
  return ctx.db.transaction((tx) => {
    getTrip(tx, tripId);
    if (input.destinationId) getDestination(tx, tripId, input.destinationId);
    return insertRow(tx, ctx, tripId, "idea", schema.idea, { ...input, tripId });
  });
}

/** Keeping an Idea with a Destination, or no longer, is a patch of `destinationId`. */
export function updateIdea(ctx: Ctx, tripId: string, id: string, patch: In<typeof IdeaPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getIdea(tx, tripId, id);
    if (patch.destinationId) getDestination(tx, tripId, patch.destinationId);
    return patchRow(tx, ctx, tripId, "idea", schema.idea, before, patch);
  });
}

/** Deleting an Idea also removes its Visits. */
export function deleteIdea(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => deleteIdeaRows(tx, ctx, tripId, getIdea(tx, tripId, id)));
}
