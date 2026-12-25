import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import type { PlaceHours } from "@travelog/domain/rules";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { placeHours } from "../integrations/opening-hours.ts";
import { IntegrationError, isRefusal, type PlaceProvider, REFUSAL_PAUSE_MS } from "../integrations/types.ts";
import type { Q } from "./core.ts";
import { countryAt } from "./nearness.ts";
import { isStale, knownDetails } from "./place-cache.ts";

// Opening hours for the Ideas of a Trip. They are worked out from what the place cache has, so that
// showing a Trip asks nobody; places it doesn't have yet are looked up in the background, a few at a time.

type Trip = { startDate: string; endDate: string };

/** What was worked out before. The same place in the same Trip gives the same until it is looked up again. */
const kept = new Map<string, PlaceHours | null>();
const KEEP = 5000;

/** The opening hours of these places by ref, on the days of the Trip; without one that isn't known yet. */
export function hoursOfPlaces(q: Q, trip: Trip, refs: readonly (string | null | undefined)[]) {
  const wanted = [...new Set(refs.flatMap((ref) => ref ?? []))];
  const found = new Map<string, PlaceHours>();
  for (const { ref, place, fetchedAt } of knownDetails(q, wanted)) {
    if (!place.openingHours) continue;
    const key = JSON.stringify([place.openingHours, place.location, fetchedAt, trip.startDate, trip.endDate]);
    let hours = kept.get(key);
    if (hours === undefined) {
      const countryCode = place.location ? countryAt(place.location) : null;
      hours = placeHours(place.openingHours, { countryCode, checked: fetchedAt.slice(0, 10) }, trip);
      if (kept.size >= KEEP) kept.clear();
      kept.set(key, hours);
    }
    if (hours) found.set(ref, hours);
  }
  return found;
}

/** Ideas with their opening hours. */
export function withHours<T extends { placeRef: string | null }>(q: Q, trip: Trip, ideas: readonly T[]) {
  const hours = hoursOfPlaces(
    q,
    trip,
    ideas.map((idea) => idea.placeRef),
  );
  return ideas.map((idea) => ({
    ...idea,
    /** Null when its source has none, or hasn't been asked yet. */
    hours: (idea.placeRef && hours.get(idea.placeRef)) || null,
  }));
}

/** Lookups in the background per hour: a big Trip takes a few hours instead of flooding its source. */
const PER_HOUR = 20;
/** A little under an hour, so that what runs every hour isn't held back by the run before it. */
const HOUR = 55 * 60_000;
/** One that is gone from its source is rarely back. */
const GONE_MS = 7 * 86_400_000;

type Lookups = {
  queue: Promise<unknown>;
  /** When the last lookups were, for the limit. */
  recent: number[];
  /** By ref, from when on it may be asked for again. */
  notBefore: Map<string, number>;
  pausedUntil: number;
};
const lookups = new WeakMap<Db, Lookups>();

/**
 * Looks up the places among these that aren't in the cache, or are there for so long that they should be
 * looked up again: one after another, and not the same one twice within an hour. Never throws.
 */
export function lookUpPlaces(db: Db, places: PlaceProvider | null, refs: readonly string[]): Promise<void> {
  if (!places) return Promise.resolve();
  const state = lookups.get(db) ?? {
    queue: Promise.resolve(),
    recent: [],
    notBefore: new Map(),
    pausedUntil: 0,
  };
  lookups.set(db, state);
  const now = Date.now();
  state.recent = state.recent.filter((at) => now - at < HOUR);
  for (const [ref, from] of state.notBefore) if (from <= now) state.notBefore.delete(ref);
  const wanted = [...new Set(refs)].filter((ref) => places.owns(ref) && !state.notBefore.has(ref));
  const fresh = new Set(
    knownDetails(db, wanted).flatMap(({ ref, fetchedAt }) => (isStale(fetchedAt) ? [] : [ref])),
  );
  const missing = wanted
    .filter((ref) => !fresh.has(ref))
    .slice(0, now < state.pausedUntil ? 0 : Math.max(0, PER_HOUR - state.recent.length));
  for (const ref of missing) {
    state.recent.push(now);
    state.notBefore.set(ref, now + HOUR);
  }
  const run = state.queue.then(async () => {
    for (const ref of missing) {
      if (Date.now() < state.pausedUntil) return;
      // Somebody may have opened it while it waited.
      if (knownDetails(db, [ref]).some(({ fetchedAt }) => !isStale(fetchedAt))) continue;
      try {
        // Waits also when there is an old copy, which else is answered at once and renewed behind it.
        await places.details(ref, { renew: true });
      } catch (err) {
        if (isRefusal(err)) state.pausedUntil = Date.now() + REFUSAL_PAUSE_MS;
        if (err instanceof IntegrationError && err.upstreamStatus === 404)
          state.notBefore.set(ref, Date.now() + GONE_MS);
        else console.error(`Details of ${ref}: ${(err as Error).message.split("\n")[0]}`);
      }
    }
  });
  state.queue = run;
  return run;
}

/** The places of the Visits on one day. */
export function placesOnDay(q: Q, tripId: string, date: string): string[] {
  return q
    .select({ ref: schema.idea.placeRef })
    .from(schema.planEntry)
    .innerJoin(schema.idea, eq(schema.idea.id, schema.planEntry.ideaId))
    .where(
      and(
        eq(schema.planEntry.tripId, tripId),
        eq(schema.planEntry.date, date),
        isNotNull(schema.idea.placeRef),
      ),
    )
    .all()
    .map((row) => row.ref!);
}

/** The places of Trips that aren't over: those with a Visit ahead first, by date, then the other Ideas. */
export function placesAhead(db: Db, today: string): string[] {
  const trips = db
    .select({ id: schema.trip.id })
    .from(schema.trip)
    .where(gte(schema.trip.endDate, today))
    .all()
    .map((t) => t.id);
  if (!trips.length) return [];
  const planned = db
    .select({ ref: schema.idea.placeRef })
    .from(schema.planEntry)
    .innerJoin(schema.idea, eq(schema.idea.id, schema.planEntry.ideaId))
    .where(
      and(
        inArray(schema.planEntry.tripId, trips),
        gte(schema.planEntry.date, today),
        isNotNull(schema.idea.placeRef),
      ),
    )
    .orderBy(asc(schema.planEntry.date), asc(schema.planEntry.position))
    .all();
  const others = db
    .select({ ref: schema.idea.placeRef })
    .from(schema.idea)
    .where(and(inArray(schema.idea.tripId, trips), isNotNull(schema.idea.placeRef)))
    .all();
  return [...new Set([...planned, ...others].map((row) => row.ref!))];
}
