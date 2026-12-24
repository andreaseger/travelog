import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { fold } from "@travelog/domain/rules";
import { eq } from "drizzle-orm";
import type { FoundGuide, Guide, GuideListing, GuideProvider } from "../integrations/types.ts";
import { parseGuideRef } from "../integrations/wikitext.ts";
import { RENEW_AFTER_DAYS } from "./place-cache.ts";

// What the travel guide says is fetched once and kept (ADR 0005), like what is known about places: an
// old copy is served at once and renewed behind the answer; when that fails, it stays.

/** Goes up when pages are read differently, so that the kept ones are read again. */
const READING = 1;
const DAY = 86_400_000;

export type KeptGuides = GuideProvider & {
  /** What an Idea's ref stands for; null when the guide doesn't list it (any more). */
  listing(ref: string): Promise<GuideListing | null>;
};

export function cachedGuides(db: Db, provider: GuideProvider): KeptGuides {
  const running = new Map<string, Promise<unknown>>();

  /** `keep` says under which keys the answer is kept. */
  function fetchFor<T>(key: string, ask: () => Promise<T>, keep: (data: T) => string[]): Promise<T> {
    let request = running.get(key) as Promise<T> | undefined;
    if (!request) {
      request = ask()
        .then((data) => {
          const values = { data, fetchedAt: new Date().toISOString() };
          for (const kept of keep(data))
            db.insert(schema.guideCache)
              .values({ key: kept, ...values })
              .onConflictDoUpdate({ target: schema.guideCache.key, set: values })
              .run();
          return data;
        })
        .finally(() => running.delete(key));
      running.set(key, request);
    }
    return request;
  }
  const read = (key: string) =>
    db.select().from(schema.guideCache).where(eq(schema.guideCache.key, key)).get();
  async function kept<T>(
    key: string,
    ask: () => Promise<T>,
    keep: (data: T) => string[],
    isEmpty: (data: T) => boolean = () => false,
  ): Promise<T> {
    const row = read(key);
    const age = row ? Date.now() - Date.parse(row.fetchedAt) : 0;
    if (!row) return fetchFor(key, ask, keep);
    // That there is nothing may be wrong tomorrow, and the user has no other way to ask again.
    if (age > DAY && isEmpty(row.data as T)) return fetchFor(key, ask, keep).catch(() => row.data as T);
    if (age > RENEW_AFTER_DAYS * DAY)
      fetchFor(key, ask, keep).catch((err) => console.error(`Renewing ${key}: ${(err as Error).message}`));
    return row.data as T;
  }

  const pageKey = (title: string) => `page:${READING}:${title}`;
  const page = (title: string) =>
    // Under the asked title and the page's own, where a redirect led; one that doesn't exist isn't kept.
    kept<Guide | null>(
      pageKey(title),
      () => provider.page(title),
      (guide) => (guide ? [...new Set([title, guide.title])].map(pageKey) : []),
    );

  return {
    find(name, near) {
      const at = near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : "";
      const key = `find:${READING}:${fold(name)}|${at}`;
      return kept<FoundGuide>(
        key,
        () => provider.find(name, near),
        () => [key],
        (found) => found.title === null,
      );
    },
    page,
    async listing(ref) {
      const parsed = parseGuideRef(ref);
      if (!parsed) return null;
      // A district is kept with its city, or on its own when the Destination is the district.
      const titles = [parsed.page, parsed.page.split("/")[0]!];
      const title = titles.find((t) => read(pageKey(t))) ?? parsed.page;
      return (await page(title))?.listings.find((l) => l.ref === ref) ?? null;
    },
  };
}
