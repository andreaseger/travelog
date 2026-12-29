import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { IntegrationError, type TransitLine, type TransitLinesProvider } from "../integrations/types.ts";
import type { Ctx } from "./core.ts";
import { RENEW_AFTER_DAYS } from "./place-cache.ts";
import { getDestination } from "./route.ts";

// A city's lines are fetched once and kept (ADR 0005), like what is known about places: an old copy is
// served at once and renewed behind the answer; when that fails, it stays.

const DAY = 86_400_000;
/** A request is answered within this, also when the source takes longer; proxies and phones give up. */
const PATIENCE_MS = 6000;

/** A provider that answers from the database when it can, and asks once for everybody who waits. */
export function cachedTransitLines(db: Db, provider: TransitLinesProvider): TransitLinesProvider {
  const running = new Map<string, Promise<TransitLine[]>>();
  return {
    // Kept by services/high-speed-rail.ts.
    highSpeedRail: () => provider.highSpeedRail(),
    async linesAround({ lat, lng }) {
      // About a kilometre: the source learns no more than the city.
      const at = { lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)) };
      const area = `${at.lat},${at.lng}`;
      const fetchLines = () => {
        let request = running.get(area);
        if (!request) {
          request = provider
            .linesAround(at)
            .then((data) => {
              const values = { data, fetchedAt: new Date().toISOString() };
              db.insert(schema.transitCache)
                .values({ area, ...values })
                .onConflictDoUpdate({ target: schema.transitCache.area, set: values })
                .run();
              return data;
            })
            .finally(() => running.delete(area));
          running.set(area, request);
        }
        return request;
      };
      const kept = db.select().from(schema.transitCache).where(eq(schema.transitCache.area, area)).get();
      if (!kept) return fetchLines();
      if (Date.now() - Date.parse(kept.fetchedAt) > RENEW_AFTER_DAYS * DAY)
        fetchLines().catch((err) => console.error(`Renewing transit lines: ${(err as Error).message}`));
      return kept.data as TransitLine[];
    },
  };
}

/** The lines around a Destination, or null when they are still being fetched. */
export async function transitLines(
  ctx: Ctx,
  provider: TransitLinesProvider | null,
  tripId: string,
  destinationId: string,
): Promise<TransitLine[] | null> {
  const { lat, lng } = getDestination(ctx.db, tripId, destinationId);
  if (!provider) throw new IntegrationError("Public transport lines are not set up on this server", 503);
  if (lat === null || lng === null) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const patience = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PATIENCE_MS);
  });
  // A failure after that is what the next request finds: the source is then left alone for a while.
  return Promise.race([provider.linesAround({ lat, lng }), patience]).finally(() => clearTimeout(timer));
}
