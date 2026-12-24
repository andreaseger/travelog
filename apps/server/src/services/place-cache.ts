import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { and, eq, inArray } from "drizzle-orm";
import {
  IntegrationError,
  type LookupOptions,
  type PlaceBasics,
  type PlaceDetails,
  type PlaceProvider,
} from "../integrations/types.ts";
import type { Q } from "./core.ts";

// Everything a source says about a place is fetched once and kept (ADR 0005): the app reads its
// own server, not Google or OpenStreetMap. Old copies are still served at once and renewed behind
// the answer; when that fails, the old copy stays.

/** Opening hours change, but rarely: a copy older than this is renewed the next time it is shown. */
export const RENEW_AFTER_DAYS = 90;
const DAY = 86_400_000;
export const isStale = (fetchedAt: string) => Date.now() - Date.parse(fetchedAt) > RENEW_AFTER_DAYS * DAY;

const languageOf = (options?: LookupOptions) => options?.language ?? "en";

function read(db: Db, ref: string, language: string) {
  return db
    .select()
    .from(schema.placeCache)
    .where(and(eq(schema.placeCache.ref, ref), eq(schema.placeCache.language, language)))
    .get();
}

function write(db: Db, ref: string, language: string, data: PlaceBasics | PlaceDetails, full: boolean) {
  const values = { data, full, fetchedAt: new Date().toISOString() };
  db.insert(schema.placeCache)
    .values({ ref, language, ...values })
    .onConflictDoUpdate({ target: [schema.placeCache.ref, schema.placeCache.language], set: values })
    .run();
}

/** A provider whose lookups are answered from the database when they can be. */
export function cachedPlaces(db: Db, provider: PlaceProvider): PlaceProvider {
  const running = new Map<string, Promise<PlaceDetails>>();
  const fetchDetails = (ref: string, options?: LookupOptions) => {
    const language = languageOf(options);
    const key = `${ref}|${language}`;
    let request = running.get(key);
    if (!request) {
      request = provider
        .details(ref, options)
        .then((place) => {
          write(db, ref, language, place, true);
          return place;
        })
        .finally(() => running.delete(key));
      running.set(key, request);
    }
    return request;
  };
  const details = async (ref: string, options?: LookupOptions): Promise<PlaceDetails> => {
    const kept = read(db, ref, languageOf(options));
    if (!kept?.full || options?.renew) return fetchDetails(ref, options);
    if (isStale(kept.fetchedAt))
      fetchDetails(ref, { language: options?.language }).catch((err) =>
        console.error(`Renewing ${ref}: ${(err as Error).message}`),
      );
    return kept.data as PlaceDetails;
  };
  return {
    ...provider,
    details,
    // In English everything is fetched, so what the app shows next is there already; another
    // language is only asked for the local name, which costs less.
    async basics(ref, options) {
      const language = languageOf(options);
      if (language === "en") return details(ref, options);
      const kept = read(db, ref, language);
      if (kept) return kept.data as PlaceBasics;
      const place = await provider.basics(ref, options);
      write(db, ref, language, place, false);
      return place;
    },
    async coordinates(ref, options) {
      try {
        return (await details(ref, options)).location;
      } catch (err) {
        if (err instanceof IntegrationError && err.upstreamStatus === 404) return null;
        throw err;
      }
    },
  };
}

/** What is already known about these places; asks no outside service. */
export const knownPlaces = (q: Q, refs: string[]): PlaceDetails[] =>
  knownDetails(q, refs).map(({ place }) => place);

/** The same with the ref each was asked for by, and when. */
export function knownDetails(q: Q, refs: string[]) {
  return q
    .select({
      ref: schema.placeCache.ref,
      data: schema.placeCache.data,
      fetchedAt: schema.placeCache.fetchedAt,
    })
    .from(schema.placeCache)
    .where(
      and(
        inArray(schema.placeCache.ref, refs),
        eq(schema.placeCache.language, "en"),
        eq(schema.placeCache.full, true),
      ),
    )
    .all()
    .map(({ ref, data, fetchedAt }) => ({ ref, place: data as PlaceDetails, fetchedAt }));
}
