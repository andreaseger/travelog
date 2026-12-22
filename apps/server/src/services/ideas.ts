import { schema } from "@travelog/domain/db";
import { dayNumberOf } from "@travelog/domain/rules";
import { and, asc, eq, inArray } from "drizzle-orm";
import { type Ctx, insertRow, must, patchRow, type Q } from "./core.ts";
import type { IdeaCreate, IdeaPatch, In } from "./inputs.ts";
import { deleteIdeaRows, getDestination } from "./route.ts";
import { getTrip } from "./trips.ts";

export function getIdea(q: Q, tripId: string, id: string) {
  const row = q
    .select({ idea: schema.idea })
    .from(schema.idea)
    .innerJoin(schema.destination, eq(schema.destination.id, schema.idea.destinationId))
    .where(and(eq(schema.idea.id, id), eq(schema.destination.tripId, tripId)))
    .get();
  return must(row, "Idea").idea;
}

/** A Destination's idea board: every Idea with its Visit badges (the Days it is scheduled on). */
export function listIdeas(ctx: Ctx, tripId: string, destinationId: string) {
  getDestination(ctx.db, tripId, destinationId);
  const trip = getTrip(ctx.db, tripId);
  const ideas = ctx.db
    .select()
    .from(schema.idea)
    .where(eq(schema.idea.destinationId, destinationId))
    .orderBy(asc(schema.idea.name))
    .all();
  const visits = ideas.length
    ? ctx.db
        .select({
          id: schema.planEntry.id,
          ideaId: schema.planEntry.ideaId,
          date: schema.planEntry.date,
          status: schema.planEntry.status,
          position: schema.planEntry.position,
        })
        .from(schema.planEntry)
        .where(
          inArray(
            schema.planEntry.ideaId,
            ideas.map((i) => i.id),
          ),
        )
        .orderBy(asc(schema.planEntry.date), asc(schema.planEntry.position))
        .all()
    : [];
  return ideas.map((idea) => ({
    ...idea,
    visits: visits
      .filter((v) => v.ideaId === idea.id)
      .map((v) => ({
        entryId: v.id,
        date: v.date,
        dayNumber: dayNumberOf(trip, v.date),
        status: v.status,
        /** Its place in that Day Plan, so a list of a day's Visits can keep their order. */
        position: v.position,
      })),
  }));
}

export function createIdea(ctx: Ctx, tripId: string, destinationId: string, input: In<typeof IdeaCreate>) {
  return ctx.db.transaction((tx) => {
    getDestination(tx, tripId, destinationId);
    return insertRow(tx, ctx, tripId, "idea", schema.idea, { ...input, destinationId });
  });
}

/** Moving an Idea to another Destination is a patch of `destinationId`. */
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
