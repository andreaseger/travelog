import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { IntegrationError, type TransitLinesProvider } from "../integrations/types.ts";

// The world's high-speed railways on the map. The apps come with a copy; somebody can have the server
// fetch a newer one, which they then use instead (decision 113).

const KEY = "high-speed-rail";
const row = eq(schema.transitCache.area, KEY);

export type HighSpeedRail = ReturnType<typeof createHighSpeedRail>;

export function createHighSpeedRail(db: Db, provider: TransitLinesProvider | null) {
  let updating = false;
  let problem: string | null = null;

  const kept = () => db.select().from(schema.transitCache).where(row).get() ?? null;

  async function fetchLines(from: TransitLinesProvider) {
    updating = true;
    problem = null;
    try {
      const data = await from.highSpeedRail();
      // Railways don't vanish: then it is the source that lacks some.
      if (data.flat().length < ((kept()?.data as typeof data | undefined)?.flat().length ?? 0) / 2)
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
    status() {
      const own = db.select({ at: schema.transitCache.fetchedAt }).from(schema.transitCache).where(row).get();
      return {
        /** When the server's own copy was fetched; null while there is only the one in the apps. */
        fetchedAt: own?.at ?? null,
        updating,
        /** Why the last update failed. */
        problem,
      };
    },
    /** Starts fetching, which takes minutes; `status` tells when it is done. */
    update() {
      if (!provider) throw new IntegrationError("Map data can't be fetched on this server", 503);
      if (!updating) void fetchLines(provider);
      return this.status();
    },
    /** The server's own copy, or null. */
    lines: kept,
  };
}
