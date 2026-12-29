import { eq, getColumns, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/sqlite-core";
import { spot, tripIdea } from "./schema/trip.ts";

const {
  id: _i,
  notes,
  durationMin,
  notSameAs: _n,
  createdAt: _c,
  updatedAt: _u,
  ...shared
} = getColumns(spot);

/**
 * The Ideas of the Trips as everything reads them: the Trip's row with what its spot says, and the
 * Trip's own notes and duration where it has some. It is a subquery and not a view of the database,
 * so migrations can still rebuild the tables. Writes go through `idea-rows.ts` on the server.
 */
export const idea = new QueryBuilder()
  .select({
    ...getColumns(tripIdea),
    spotId: sql<string>`${tripIdea.spotId}`.as("the_spot_id"),
    ...shared,
    notes: sql<string>`coalesce(${tripIdea.ownNotes}, ${notes})`.as("notes"),
    durationMin: sql<number>`coalesce(${tripIdea.ownDurationMin}, ${durationMin})`
      .mapWith(durationMin)
      .as("duration_min"),
  })
  .from(tripIdea)
  .innerJoin(spot, eq(spot.id, tripIdea.spotId))
  .as("idea_on_trip");
