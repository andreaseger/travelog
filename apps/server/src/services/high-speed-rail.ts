import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import shippedDate from "../../data/high-speed-rail/high-speed-rail-date.json";
import shipped from "../../data/high-speed-rail/high-speed-rail.json";
import { IntegrationError, type TransitLine, type TransitLinesProvider } from "../integrations/types.ts";

// The world's high-speed railways on the map. The server comes with a copy to start from; "Update" in
// Settings has it fetch a newer one, kept in the database (decision 113). `fetchedAt` is what tells the
// apps cheaply whether theirs is still the same.

const KEY = "high-speed-rail";
const row = eq(schema.transitCache.area, KEY);

export type HighSpeedRail = ReturnType<typeof createHighSpeedRail>;

export function createHighSpeedRail(db: Db, provider: TransitLinesProvider | null) {
  let updating = false;
  let problem: string | null = null;

  const updatedAt = () =>
    db.select({ at: schema.transitCache.fetchedAt }).from(schema.transitCache).where(row).get()?.at ?? "";
  // A new version of the server may come with a newer copy than was fetched.
  const fetchedAt = () => [updatedAt(), shippedDate.fetchedAt].toSorted().at(-1)!;
  const lines = () => {
    const kept = db.select().from(schema.transitCache).where(row).get();
    return (kept && kept.fetchedAt > shippedDate.fetchedAt
      ? kept.data
      : shipped.coordinates) as unknown as TransitLine["paths"];
  };

  async function fetchLines(from: TransitLinesProvider) {
    updating = true;
    problem = null;
    try {
      const data = await from.highSpeedRail();
      // Railways don't vanish: then it is the source that lacks some.
      if (data.flat().length < lines().flat().length / 2)
        throw new Error("OpenStreetMap has less than half of the lines there were");
      const values = { data, fetchedAt: new Date().toISOString() };
      db.insert(schema.transitCache)
        .values({ area: KEY, ...values })
        .onConflictDoUpdate({ target: schema.transitCache.area, set: values })
        .run();
    } catch (err) {
      console.error(`Updating the high-speed railways: ${(err as Error).message}`);
      problem = "OpenStreetMap didn't give the lines. The map keeps the lines it had; try again later.";
    } finally {
      updating = false;
    }
  }

  return {
    status: () => ({
      fetchedAt: fetchedAt(),
      updating,
      /** Why the last update failed. */
      problem,
    }),
    /** Starts fetching, which takes minutes; `status` tells when it is done. */
    update() {
      if (!provider) throw new IntegrationError("Map data can't be fetched on this server", 503);
      if (!updating) void fetchLines(provider);
      return this.status();
    },
    lines,
  };
}
