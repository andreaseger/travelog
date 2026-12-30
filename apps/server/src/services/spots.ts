import { schema } from "@travelog/domain/db";
import { maybeSamePlace } from "@travelog/domain/rules";
import { and, asc, eq } from "drizzle-orm";
import { changedFields, type Ctx, DomainError, type Q, recordUpdate } from "./core.ts";
import {
  deleteIdeaRows,
  getSpot,
  type Idea,
  insertSpot,
  joinSpot,
  knownSpot,
  type Spot,
  type SpotValues,
} from "./idea-rows.ts";
import { visitedOn } from "./ideas.ts";
import type { In, SpotCreate, SpotPatch } from "./inputs.ts";
import { cityAt } from "./nearness.ts";
import { listTrips } from "./trips.ts";

// All Ideas (ADR 0010): what everyone on this server has saved, whichever Trip it came from. An Idea
// goes by the id of its spot here. Which Trips it is on is told for the user's own Trips only.

/** All Ideas by name, each with the user's Trips it is on and the ones that may be the same place. */
export function listSpots(ctx: Ctx) {
  const today = new Date().toISOString().slice(0, 10);
  const trips = new Map(listTrips(ctx).map((t) => [t.id, t]));
  const spots = ctx.db.select().from(schema.spot).orderBy(asc(schema.spot.name)).all();
  const { tripIdea, planEntry } = schema;
  const dates = new Map<string, string[]>();
  for (const { ideaId, date } of ctx.db
    .select({ ideaId: planEntry.ideaId, date: planEntry.date })
    .from(planEntry)
    .orderBy(asc(planEntry.date))
    .all())
    if (ideaId) dates.set(ideaId, [...(dates.get(ideaId) ?? []), date]);
  const on = new Map<string, { tripId: string; ideaId: string; hidden: boolean }[]>();
  for (const row of ctx.db.select().from(tripIdea).all())
    on.set(row.spotId!, [
      ...(on.get(row.spotId!) ?? []),
      { tripId: row.tripId, ideaId: row.id, hidden: row.hiddenAt !== null },
    ]);
  const same = pairs(spots, (id) => (on.get(id) ?? []).map((t) => t.tripId));
  const visited = visitedOn(ctx);
  return spots.map(({ notSameAs: _s, coordsFetchedAt: _f, ...spot }) => ({
    ...spot,
    city: cityAt(spot),
    visited: visited.get(spot.id) ?? null,
    trips: (on.get(spot.id) ?? []).flatMap(({ tripId, ideaId, hidden }) => {
      const trip = trips.get(tripId);
      return trip
        ? [
            {
              tripId,
              name: trip.name,
              over: trip.endDate < today,
              ideaId,
              hidden,
              dates: dates.get(ideaId) ?? [],
            },
          ]
        : [];
    }),
    maybeSame: same.get(spot.id) ?? [],
  }));
}

/** Who may be the same place as whom, unless that was denied or a Trip has both. */
function pairs(spots: readonly Spot[], tripsOf: (id: string) => string[]) {
  const found = new Map<string, string[]>();
  const add = (a: string, b: string) => found.set(a, [...(found.get(a) ?? []), b]);
  // From south to north, so each is only compared with those up to 2 km (0.02°) further.
  const sorted = spots.filter((s) => s.lat !== null).sort((a, b) => a.lat! - b.lat!);
  sorted.forEach((a, i) => {
    for (let j = i + 1; j < sorted.length && sorted[j]!.lat! - a.lat! < 0.02; j++) {
      const b = sorted[j]!;
      if (!maybeSamePlace(a, b) || a.notSameAs.includes(b.id) || b.notSameAs.includes(a.id)) continue;
      const others = tripsOf(b.id);
      if (tripsOf(a.id).some((t) => others.includes(t))) continue;
      add(a.id, b.id);
      add(b.id, a.id);
    }
  });
  return found;
}

const spotNow = (ctx: Ctx, id: string) => {
  const found = listSpots(ctx).find((s) => s.id === id);
  if (!found) throw new DomainError("notFound", "Idea not found");
  return found;
};

/** Saves an Idea without a Trip. A place that is there already is kept, with what is new about it. */
export function createSpot(ctx: Ctx, { id, ...input }: In<typeof SpotCreate>) {
  const made = ctx.db.transaction((tx) => {
    // Sent again after its answer was lost.
    if (id && tx.select().from(schema.spot).where(eq(schema.spot.id, id)).get()) return id;
    const known = knownSpot(tx, input.placeRef);
    if (!known) return insertSpot(tx, id ?? crypto.randomUUID(), input).id;
    // Its duration stays; notes that differ are put below the ones there.
    if (joinSpot(tx, known, input).ownNotes)
      tx.update(schema.spot)
        .set({ notes: `${known.notes}\n\n${input.notes}` })
        .where(eq(schema.spot.id, known.id))
        .run();
    return known.id;
  });
  return spotNow(ctx, made);
}

const ideasOf = (q: Q, spotId: string): Idea[] =>
  q.select().from(schema.idea).where(eq(schema.idea.spotId, spotId)).all();

/** Changes an Idea on every Trip; each has it in its history. */
export function updateSpot(ctx: Ctx, id: string, patch: In<typeof SpotPatch> & Pick<SpotValues, "picture">) {
  ctx.db.transaction((tx) => {
    const before = getSpot(tx, id);
    const changed = changedFields<Record<string, unknown>>(before, patch) as Partial<SpotValues>;
    if (!Object.keys(changed).length) return;
    for (const idea of ideasOf(tx, id)) {
      const { notes, durationMin, ...rest } = changed;
      recordUpdate(tx, ctx, idea.tripId, "idea", idea.id, idea as Record<string, unknown>, {
        ...rest,
        ...(notes !== undefined && idea.ownNotes === null ? { notes } : {}),
        ...(durationMin !== undefined && idea.ownDurationMin === null ? { durationMin } : {}),
      });
    }
    tx.update(schema.spot).set(changed).where(eq(schema.spot.id, id)).run();
  });
  return spotNow(ctx, id);
}

/** Deletes an Idea everywhere, with its Visits on every Trip. Refused while somebody else's Trip has it. */
export function deleteSpot(ctx: Ctx, id: string) {
  ctx.db.transaction((tx) => {
    getSpot(tx, id);
    const mine = new Set(listTrips(ctx).map((t) => t.id));
    const ideas = ideasOf(tx, id);
    if (ideas.some((i) => !mine.has(i.tripId)))
      throw new DomainError("conflict", "This Idea is on a Trip of somebody else. Hide it on yours instead.");
    for (const idea of ideas) deleteIdeaRows(tx, ctx, idea.tripId, idea);
    tx.delete(schema.spot).where(eq(schema.spot.id, id)).run();
  });
}

/**
 * Makes two Ideas one: `other` goes, and its Trips get this one. What only `other` knew is added; a
 * Trip whose notes or duration were different keeps them as its own. Different notes that no Trip
 * keeps are put below the ones there.
 */
export function mergeSpots(ctx: Ctx, id: string, otherId: string) {
  if (id === otherId) throw new DomainError("invalid", "These are the same Idea already");
  ctx.db.transaction((tx) => {
    const { tripIdea, spot } = schema;
    const into = getSpot(tx, id);
    const other = getSpot(tx, otherId);
    const there = new Set(ideasOf(tx, id).map((i) => i.tripId));
    const ideas = tx.select().from(tripIdea).where(eq(tripIdea.spotId, otherId)).all();
    if (ideas.some((i) => there.has(i.tripId)))
      throw new DomainError("conflict", "A Trip has both of them. Hide or delete one there first.");
    if (into.lat === null || (into.placeRef === null && other.placeRef !== null)) {
      const { placeRef, lat, lng, coordsFetchedAt } = other;
      tx.update(spot).set({ placeRef, lat, lng, coordsFetchedAt }).where(eq(spot.id, id)).run();
    }
    const { ownNotes = null, ownDurationMin = null } = joinSpot(tx, into, other);
    if (ownNotes !== null && ideas.every((i) => i.ownNotes !== null))
      tx.update(spot)
        .set({ notes: `${into.notes}\n\n${ownNotes}` })
        .where(eq(spot.id, id))
        .run();
    for (const idea of ideas)
      tx.update(tripIdea)
        .set({
          spotId: id,
          ownNotes: idea.ownNotes ?? ownNotes,
          ownDurationMin: idea.ownDurationMin ?? ownDurationMin,
        })
        .where(and(eq(tripIdea.id, idea.id)))
        .run();
    tx.delete(spot).where(eq(spot.id, otherId)).run();
  });
  return spotNow(ctx, id);
}

/** Two that look like one place aren't; nobody is asked about them again. */
export function keepApart(ctx: Ctx, id: string, otherId: string) {
  ctx.db.transaction((tx) => {
    getSpot(tx, otherId);
    const { notSameAs } = getSpot(tx, id);
    tx.update(schema.spot)
      .set({ notSameAs: [...new Set([...notSameAs, otherId])] })
      .where(eq(schema.spot.id, id))
      .run();
  });
}
