import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { openDb, schema } from "../src/db.ts";

describe("database", () => {
  test("migrations apply and a trip round-trips with its stops", async () => {
    const db = openDb(":memory:");
    const [trip] = await db
      .insert(schema.trip)
      .values({ name: "Korea → Japan", startDate: "2027-04-01", endDate: "2027-05-22" })
      .returning();
    const [dest] = await db
      .insert(schema.destination)
      .values({ tripId: trip!.id, name: "Seoul", localName: "서울", lang: "ko", timeZone: "Asia/Seoul" })
      .returning();
    await db.insert(schema.stop).values({
      tripId: trip!.id,
      destinationId: dest!.id,
      position: 0,
      arriveDate: "2027-04-01",
      departDate: "2027-04-12",
    });
    const stops = await db.select().from(schema.stop).where(eq(schema.stop.tripId, trip!.id));
    expect(stops).toHaveLength(1);
    expect(stops[0]!.position).toBe(0);
    // Nothing set: a new Trip inherits its settings.
    expect(trip).toMatchObject({ homeName: null, dayStart: null, currency: null, localNames: null });
  });
});
