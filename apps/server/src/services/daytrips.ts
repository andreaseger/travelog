import { schema } from "@travelog/domain/db";
import { and, eq } from "drizzle-orm";
import { type Ctx, DomainError, deleteRow, insertRow, must } from "./core.ts";
import { checkDate } from "./days.ts";
import type { DayTripCreate, In } from "./inputs.ts";
import { getDestination } from "./route.ts";

/** Marks a Destination as a Day Trip on a date: its Visits belong there, whatever the route says. */
export function addDayTrip(ctx: Ctx, tripId: string, date: string, input: In<typeof DayTripCreate>) {
  return ctx.db.transaction((tx) => {
    checkDate(tx, tripId, date);
    const destination = getDestination(tx, tripId, input.destinationId);
    const stops = tx.select().from(schema.stop).where(eq(schema.stop.destinationId, destination.id)).all();
    if (stops.some((s) => s.arriveDate <= date && date <= s.departDate)) {
      throw new DomainError("invalid", `You're in ${destination.name} that day, so it's no Day Trip`);
    }
    const existing = tx
      .select()
      .from(schema.dayTrip)
      .where(
        and(
          eq(schema.dayTrip.tripId, tripId),
          eq(schema.dayTrip.date, date),
          eq(schema.dayTrip.destinationId, destination.id),
        ),
      )
      .get();
    return existing ?? insertRow(tx, ctx, tripId, "dayTrip", schema.dayTrip, { ...input, tripId, date });
  });
}

/** The Visits stay on the day, and are a Conflict again. */
export function removeDayTrip(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => {
    const row = tx
      .select()
      .from(schema.dayTrip)
      .where(and(eq(schema.dayTrip.id, id), eq(schema.dayTrip.tripId, tripId)))
      .get();
    deleteRow(tx, ctx, tripId, "dayTrip", schema.dayTrip, must(row, "Day Trip"));
  });
}
