import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { and, eq, isNull, like, lt, or } from "drizzle-orm";
import type { PlaceProvider } from "../integrations/types.ts";

// Google allows keeping a place's coordinates for 30 days (ADR 0002). Coordinates of Ideas, Stays and
// Destinations with a place ref are refreshed once they are two weeks old, so a missed run or two still keeps
// them inside the limit. Coordinates that could not be refreshed for 30 days are removed, and so are
// cached travel times (route_cache) older than 30 days.

const DAY = 86_400_000;
export const REFRESH_AFTER_DAYS = 14;
export const KEEP_DAYS = 30;

export type RefreshResult = { refreshed: number; cleared: number; failed: number };

/** Refreshes stale provider coordinates of Ideas, Stays and Destinations, at most `limit` places per run. */
export async function refreshCoordinates(
  db: Db,
  places: PlaceProvider,
  options: { now?: Date; limit?: number } = {},
): Promise<RefreshResult> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 500;
  const staleBefore = new Date(now.getTime() - REFRESH_AFTER_DAYS * DAY).toISOString();
  const expiredBefore = new Date(now.getTime() - KEEP_DAYS * DAY).toISOString();
  const result: RefreshResult = { refreshed: 0, cleared: 0, failed: 0 };

  for (const table of [schema.idea, schema.stay, schema.destination]) {
    const stale = and(
      like(table.placeRef, `${places.id}:%`),
      or(isNull(table.coordsFetchedAt), lt(table.coordsFetchedAt, staleBefore)),
    );
    const rows = db
      .select({ placeRef: table.placeRef, coordsFetchedAt: table.coordsFetchedAt })
      .from(table)
      .where(stale)
      .limit(limit)
      .all();
    const refs = [...new Set(rows.map((r) => r.placeRef!))];
    for (const ref of refs) {
      const sameRef = and(eq(table.placeRef, ref), stale);
      let location: { lat: number; lng: number } | null = null;
      try {
        location = await places.coordinates(ref);
      } catch (err) {
        console.error(`Coordinates of ${ref}: ${(err as Error).message}`);
      }
      if (location) {
        db.update(table)
          .set({ lat: location.lat, lng: location.lng, coordsFetchedAt: now.toISOString() })
          .where(sameRef)
          .run();
        result.refreshed++;
        continue;
      }
      result.failed++;
      const expired = db
        .update(table)
        .set({ lat: null, lng: null, coordsFetchedAt: null })
        .where(and(sameRef, lt(table.coordsFetchedAt, expiredBefore)))
        .returning({ placeRef: table.placeRef })
        .all();
      if (expired.length > 0) result.cleared++;
    }
  }
  return result;
}

/** Deletes cached travel times older than 30 days; returns how many. */
export function purgeRouteCache(db: Db, now = new Date()) {
  const expiredBefore = new Date(now.getTime() - KEEP_DAYS * DAY).toISOString();
  return db.delete(schema.routeCache).where(lt(schema.routeCache.fetchedAt, expiredBefore)).run().changes;
}

/**
 * Purges old travel times and, with a place provider, refreshes coordinates: at startup and then
 * once a day. Returns a function that stops it.
 */
export function scheduleGoogleRetention(db: Db, places: PlaceProvider | null): () => void {
  const run = () => {
    try {
      purgeRouteCache(db);
    } catch (err) {
      console.error(`Purging travel times failed: ${(err as Error).message}`);
    }
    if (!places) return;
    refreshCoordinates(db, places)
      .then((r) => {
        if (r.refreshed || r.failed) console.log(`Coordinates refreshed: ${JSON.stringify(r)}`);
      })
      .catch((err) => console.error(`Coordinates refresh failed: ${(err as Error).message}`));
  };
  const first = setTimeout(run, 10_000);
  const daily = setInterval(run, DAY);
  return () => {
    clearTimeout(first);
    clearInterval(daily);
  };
}
