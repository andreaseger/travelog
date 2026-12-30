import { schema } from "@travelog/domain/db";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import {
  changedFields,
  type Ctx,
  deleteRow,
  must,
  notFound,
  type Q,
  recordSnapshot,
  recordUpdate,
} from "./core.ts";

// Writing the Ideas of a Trip (ADR 0010). Read, an Idea is one flat row (`schema.idea`); written, it
// is two: the spot all Trips share, and the Trip's own row. The history has the flat one, under the
// id of the Trip's row, so undo and list_changes see an Idea like any other row.

export type Idea = ReturnType<typeof row>;
export type Spot = typeof schema.spot.$inferSelect;
export type SpotValues = Omit<typeof schema.spot.$inferInsert, "id" | "notSameAs">;
/** What an Idea is made of; what is left out takes the default, or what its spot says already. */
export type IdeaValues = SpotValues &
  Pick<
    typeof schema.tripIdea.$inferInsert,
    "id" | "destinationId" | "priority" | "ownNotes" | "ownDurationMin" | "hiddenAt"
  > & { spotId?: string };

const SHARED = [
  "name",
  "localName",
  "localNameHidden",
  "category",
  "durationMin",
  "placeRef",
  "lat",
  "lng",
  "coordsFetchedAt",
  "address",
  "notes",
  "links",
  "picture",
] as const satisfies readonly (keyof Spot)[];
const OWN = ["destinationId", "priority", "hiddenAt", "ownNotes", "ownDurationMin"] as const;

const pick = <T extends object, K extends keyof T>(from: T, keys: readonly K[]) =>
  Object.fromEntries(keys.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key]]]))) as Partial<
    Pick<T, K>
  >;

const row = (q: Q, id: string) => q.select().from(schema.idea).where(eq(schema.idea.id, id)).get()!;

export const getSpot = (q: Q, id: string) =>
  must(q.select().from(schema.spot).where(eq(schema.spot.id, id)).get(), "Idea");

/** The id an Idea has on a Trip that has no row for it yet: the same on every device, until and after it gets one. */
export const nearId = (spotId: string, tripId: string) => `${spotId}~${tripId}`;
const spotOfNearId = (id: string, tripId: string) =>
  id.endsWith(`~${tripId}`) ? id.slice(0, -tripId.length - 1) : null;

export function findIdea(q: Q, tripId: string, id: string): Idea | undefined {
  return q
    .select()
    .from(schema.idea)
    .where(and(eq(schema.idea.id, id), eq(schema.idea.tripId, tripId)))
    .get();
}

/**
 * An Idea of the Trip to write to or schedule. One that only showed there, because it is near, gets
 * its row now.
 */
export function ownIdea(q: Q, ctx: Ctx, tripId: string, id: string): Idea {
  const found = findIdea(q, tripId, id);
  if (found) return found;
  const spotId = spotOfNearId(id, tripId);
  const spot = spotId && q.select().from(schema.spot).where(eq(schema.spot.id, spotId)).get();
  if (!spot) throw notFound("Idea");
  // It may have got its row under another id since the list was loaded.
  const there = onTrip(q, tripId, spot.id);
  return there ?? insertIdea(q, ctx, tripId, { id, name: spot.name, spotId: spot.id });
}

export const onTrip = (q: Q, tripId: string, spotId: string): Idea | undefined =>
  q
    .select()
    .from(schema.idea)
    .where(and(eq(schema.idea.tripId, tripId), eq(schema.idea.spotId, spotId)))
    .get();

/**
 * Adds an Idea to a Trip. A place that is known already is taken as it is, with what is new about it
 * (`joinSpot`), unless the Trip has it: a second one there is meant as one of its own.
 */
export function insertIdea(q: Q, ctx: Ctx, tripId: string, values: IdeaValues): Idea {
  const id = values.id ?? crypto.randomUUID();
  const asked = values.spotId
    ? q.select().from(schema.spot).where(eq(schema.spot.id, values.spotId)).get()
    : undefined;
  const hidden = asked ? undefined : hiddenAgain(q, tripId, values.placeRef);
  if (hidden) {
    const joined = joinSpot(q, getSpot(q, hidden.spotId), values);
    return patchIdea(q, ctx, tripId, row(q, hidden.id), {
      ...pick(values, OWN),
      ...joined,
      hiddenAt: null,
    });
  }
  const known = asked ?? knownSpot(q, values.placeRef, tripId);
  const own = { ...pick(values, OWN), ...(known && !asked ? joinSpot(q, known, values) : {}) };
  const spotId = known?.id ?? insertSpot(q, values.spotId ?? id, values).id;
  q.insert(schema.tripIdea)
    .values({ ...own, id, tripId, spotId })
    .run();
  const made = row(q, id);
  recordSnapshot(q, ctx, tripId, "idea", "create", made);
  return made;
}

export function insertSpot(q: Q, id: string, values: SpotValues): Spot {
  const taken = q.select().from(schema.spot).where(eq(schema.spot.id, id)).get();
  return q
    .insert(schema.spot)
    .values({ name: values.name, ...pick(values, SHARED), id: taken ? crypto.randomUUID() : id })
    .returning()
    .get();
}

/** Adding a place that was hidden on the Trip shows it again. */
const hiddenAgain = (q: Q, tripId: string, placeRef: string | null | undefined) =>
  placeRef
    ? q
        .select()
        .from(schema.idea)
        .where(
          and(
            eq(schema.idea.tripId, tripId),
            eq(schema.idea.placeRef, placeRef),
            isNotNull(schema.idea.hiddenAt),
          ),
        )
        .get()
    : undefined;

/** The place with this ref, if it isn't on the Trip already. */
export function knownSpot(q: Q, placeRef: string | null | undefined, tripId?: string): Spot | undefined {
  if (!placeRef) return undefined;
  return q
    .select()
    .from(schema.spot)
    .where(eq(schema.spot.placeRef, placeRef))
    .orderBy(schema.spot.createdAt)
    .all()
    .find((spot) => !tripId || !onTrip(q, tripId, spot.id));
}

/**
 * What adding a known place again says about it: fills in what the spot has nothing for, and
 * returns what then has to be the Trip's own because the spot says something else.
 */
export function joinSpot(q: Q, spot: Spot, values: Partial<SpotValues>) {
  const notes = values.notes?.trim() ? values.notes : undefined;
  const links = [...new Set([...spot.links, ...(values.links ?? [])])];
  const patch = {
    ...(spot.localName === null && values.localName ? { localName: values.localName } : {}),
    ...(spot.address === null && values.address ? { address: values.address } : {}),
    ...(notes && !spot.notes.trim() ? { notes } : {}),
    ...(links.length > spot.links.length ? { links } : {}),
    ...(spot.picture === null && values.picture ? { picture: values.picture } : {}),
  };
  if (Object.keys(patch).length) q.update(schema.spot).set(patch).where(eq(schema.spot.id, spot.id)).run();
  return {
    ...(notes && spot.notes.trim() && notes !== spot.notes ? { ownNotes: notes } : {}),
    ...(values.durationMin !== undefined && values.durationMin !== spot.durationMin
      ? { ownDurationMin: values.durationMin }
      : {}),
  };
}

type IdeaChange = Partial<Omit<IdeaValues, "id" | "spotId">>;

/**
 * Changes an Idea: what is shared changes on every Trip. Notes and duration go where they come from:
 * to the Trip's own ones if it has them, else to the shared ones.
 */
export function patchIdea(q: Q, ctx: Ctx, tripId: string, before: Idea, patch: IdeaChange): Idea {
  const changed = changedFields<Record<string, unknown>>(before, patch) as IdeaChange;
  if (!Object.keys(changed).length) return before;
  const shared: Partial<SpotValues> = pick(changed, SHARED);
  const own = pick(changed, OWN);
  // Sent together, the Trip's own one wins and the shared one is left alone.
  const ownNotes = patch.ownNotes === undefined ? before.ownNotes : patch.ownNotes;
  if (shared.notes !== undefined && ownNotes !== null) {
    if (patch.ownNotes === undefined) own.ownNotes = shared.notes;
    delete shared.notes;
  }
  const ownDuration = patch.ownDurationMin === undefined ? before.ownDurationMin : patch.ownDurationMin;
  if (shared.durationMin !== undefined && ownDuration !== null) {
    if (patch.ownDurationMin === undefined) own.ownDurationMin = shared.durationMin;
    delete shared.durationMin;
  }
  if (Object.keys(shared).length)
    q.update(schema.spot).set(shared).where(eq(schema.spot.id, before.spotId)).run();
  if (Object.keys(own).length)
    q.update(schema.tripIdea).set(own).where(eq(schema.tripIdea.id, before.id)).run();
  recordUpdate(q, ctx, tripId, "idea", before.id, before as Record<string, unknown>, changed);
  return row(q, before.id);
}

/** Whether a spot is only there because of this Idea: it came with it, and no other Trip has it. */
export const isOnlyHere = (q: Q, idea: Idea) =>
  idea.spotId === idea.id &&
  !q
    .select({ id: schema.tripIdea.id })
    .from(schema.tripIdea)
    .where(and(eq(schema.tripIdea.spotId, idea.spotId), ne(schema.tripIdea.id, idea.id)))
    .get();

/** Takes the Visits of an Idea off their days. */
export function deleteVisits(q: Q, ctx: Ctx, tripId: string, ideaId: string) {
  const visits = q.select().from(schema.planEntry).where(eq(schema.planEntry.ideaId, ideaId)).all();
  for (const visit of visits) deleteRow(q, ctx, tripId, "planEntry", schema.planEntry, visit);
}

/** Takes an Idea with its Visits off the Trip, and the spot with it when it is only there for it. */
export function deleteIdeaRows(q: Q, ctx: Ctx, tripId: string, idea: Idea) {
  deleteVisits(q, ctx, tripId, idea.id);
  const alone = isOnlyHere(q, idea);
  q.delete(schema.tripIdea).where(eq(schema.tripIdea.id, idea.id)).run();
  if (alone) q.delete(schema.spot).where(eq(schema.spot.id, idea.spotId)).run();
  recordSnapshot(q, ctx, tripId, "idea", "delete", idea);
}

/** The Ideas a Trip has rows for and shows. */
export const shownOn = (tripId: string) => and(eq(schema.idea.tripId, tripId), isNull(schema.idea.hiddenAt));
