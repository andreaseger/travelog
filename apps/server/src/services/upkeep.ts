import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { and, eq, isNotNull, isNull, lt, notLike } from "drizzle-orm";
import type { PlaceProvider } from "../integrations/types.ts";
import { GUIDE_REF } from "../integrations/wikitext.ts";
import { ROUTE_CACHE_DAYS } from "./days.ts";
import { purgeRemovedDocuments } from "./documents.ts";
import { lookUpPlaces, placesAhead } from "./place-hours.ts";

// Upkeep of what came from outside services (ADR 0005). Places keep their coordinates for
// good; this only fills in the ones saved without (the source didn't answer, or an agent gave a
// bare ref), looks up places ahead whose opening hours aren't known or old, and drops travel times too
// old to be used, and links to Documents removed days ago.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const isoDate = (at: number) => new Date(at).toISOString().slice(0, 10);
/** Lookups per run and table: a long import is spread over days instead of spending a day's quota. */
const PER_RUN = 20;

/** Looks up the coordinates of Ideas, Stays and Destinations that have a place ref but none. */
export async function fillCoordinates(db: Db, places: PlaceProvider) {
  const result = { filled: 0, failed: 0 };
  for (const table of [schema.idea, schema.stay, schema.destination]) {
    // A guide that gives no position won't have one tomorrow: those would take the places of others.
    const missing = and(
      isNotNull(table.placeRef),
      isNull(table.lat),
      notLike(table.placeRef, `${GUIDE_REF}%`),
    );
    const rows = db.selectDistinct({ ref: table.placeRef }).from(table).where(missing).limit(PER_RUN).all();
    for (const ref of rows.map((r) => r.ref!).filter((r) => places.owns(r))) {
      let location: { lat: number; lng: number } | null = null;
      try {
        location = await places.coordinates(ref);
      } catch (err) {
        console.error(`Coordinates of ${ref}: ${(err as Error).message}`);
      }
      if (!location) {
        result.failed++;
        continue;
      }
      db.update(table)
        .set({ lat: location.lat, lng: location.lng, coordsFetchedAt: new Date().toISOString() })
        .where(and(eq(table.placeRef, ref), missing))
        .run();
      result.filled++;
    }
  }
  return result;
}

/** Deletes travel times older than they are used for; returns how many. */
export function purgeRouteCache(db: Db, now = new Date()) {
  const expiredBefore = new Date(now.getTime() - ROUTE_CACHE_DAYS * DAY).toISOString();
  return db.delete(schema.routeCache).where(lt(schema.routeCache.fetchedAt, expiredBefore)).run().changes;
}

/** Runs the upkeep at startup and then once a day, and looks up places every hour. Returns a function that stops it. */
export function scheduleUpkeep(db: Db, places: PlaceProvider | null): () => void {
  const run = () => {
    try {
      purgeRouteCache(db);
      purgeRemovedDocuments(db);
    } catch (err) {
      console.error(`Purging failed: ${(err as Error).message}`);
    }
    if (!places) return;
    fillCoordinates(db, places)
      .then((r) => {
        if (r.filled || r.failed) console.log(`Coordinates filled in: ${JSON.stringify(r)}`);
      })
      .catch((err) => console.error(`Filling in coordinates failed: ${(err as Error).message}`));
  };
  // Only a few at a time, so every hour. From yesterday on, because it still is somewhere.
  const lookUp = () => {
    try {
      void lookUpPlaces(db, places, placesAhead(db, isoDate(Date.now() - DAY)));
    } catch (err) {
      console.error(`Looking up places failed: ${(err as Error).message}`);
    }
  };
  const first = setTimeout(run, 10_000);
  const daily = setInterval(run, DAY);
  const firstLookUp = setTimeout(lookUp, 60_000);
  const hourly = setInterval(lookUp, HOUR);
  return () => {
    clearTimeout(first);
    clearInterval(daily);
    clearTimeout(firstLookUp);
    clearInterval(hourly);
  };
}
