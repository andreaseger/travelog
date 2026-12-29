import { schema } from "@travelog/domain/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { type Ctx, DomainError, deleteRow, type Entity, insertRow, must, patchRow, type Q } from "./core.ts";
import { renumberDay } from "./days.ts";
import { deleteIdeaRows, type Idea, insertIdea, patchIdea } from "./idea-rows.ts";
import { syncLegs } from "./route.ts";

// Undo for writes that touch many rows at once: the history already has what every field was, so
// taking back a write is applying its changes the other way round. Undoing is a change like any
// other and lands in the history too. Taking back the creation of an Idea or a Visit deletes it again
// (with the Visits of the Idea), so it needs the permission to delete.

/** What bulk writes change or delete, by its name in the history. */
const TABLES = {
  trip: schema.trip,
  stop: schema.stop,
  stay: schema.stay,
  leg: schema.leg,
  legOption: schema.legOption,
  legStopover: schema.legStopover,
  segment: schema.segment,
  planEntry: schema.planEntry,
  dayPlan: schema.dayPlan,
  idea: schema.tripIdea,
} satisfies Partial<Record<Entity, unknown>>;
type Undoable = keyof typeof TABLES;

/** What may be created and taken back again: rows nothing else hangs on but Visits. */
const CREATED = new Set<string>(["idea", "planEntry"]);

/** How the refusal names what can't be undone. */
const NAMES: Partial<Record<string, string>> = {
  trip: "a Trip",
  destination: "a Destination",
  stop: "a Stop",
  stay: "a Stay",
  leg: "a Leg",
  legOption: "a Leg Option",
  legStopover: "a Stopover",
  segment: "a Segment",
  todo: "a To-do",
  inboxItem: "an Inbox item",
  document: "a Document",
};

function cantUndo(entity: string, action: string) {
  const what = NAMES[entity] ?? entity;
  return new DomainError(
    "invalid",
    action === "create"
      ? `Adding ${what} can't be undone: delete it instead`
      : `Changes to ${what} can't be undone: change it back instead`,
  );
}

/** One row per date: these step aside before their dates change back, so two days can swap. */
const ONE_PER_DATE = "dayPlan";

/**
 * The first settings of a day are recorded as a new row, but to the user they are a change like the
 * next one: they go back to what a day without settings has.
 */
function asChange<C extends { entity: string; action: string; fields: Record<string, [unknown, unknown]> }>(
  change: C,
): C {
  if (change.entity !== ONE_PER_DATE || change.action !== "create") return change;
  const { date: _date, ...fields } = change.fields;
  const were = Object.entries(fields).map(([key, [, now]]) => [key, [key === "notes" ? "" : null, now]]);
  return { ...change, action: "update", fields: Object.fromEntries(were) };
}

const changedSince = () =>
  new DomainError("conflict", "This can't be undone any more: the Trip has changed since then");

/** Runs a change of rows; when something newer is in its way, it is said so. */
function unlessTaken<T>(write: () => T): T {
  try {
    return write();
  } catch (error) {
    if (!/FOREIGN KEY|UNIQUE/i.test(`${String(error)} ${String((error as Error).cause)}`)) throw error;
    throw changedSince();
  }
}

/**
 * How many Stops start before the one before them ends or lie outside the Trip, and how many
 * Visits, notes and day settings lie outside it.
 */
function misplaced(q: Q, tripId: string) {
  const trip = must(q.select().from(schema.trip).where(eq(schema.trip.id, tripId)).get(), "Trip");
  const stops = q
    .select()
    .from(schema.stop)
    .where(eq(schema.stop.tripId, tripId))
    .orderBy(schema.stop.position)
    .all();
  const outside = (date: string) => date < trip.startDate || date > trip.endDate;
  const dated = [
    ...q
      .select({ date: schema.planEntry.date })
      .from(schema.planEntry)
      .where(eq(schema.planEntry.tripId, tripId))
      .all(),
    ...q
      .select({ date: schema.dayPlan.date })
      .from(schema.dayPlan)
      .where(eq(schema.dayPlan.tripId, tripId))
      .all(),
  ];
  return (
    stops.filter(
      (s, i) =>
        s.arriveDate < (stops[i - 1]?.departDate ?? trip.startDate) ||
        s.arriveDate < trip.startDate ||
        s.departDate > trip.endDate,
    ).length + dated.filter((d) => outside(d.date)).length
  );
}

/** Runs a write in a transaction and returns its result with the changes that undo it. */
export function undoable<T extends object>(ctx: Ctx, write: (q: Q, ctx: Ctx) => T): T & { undo: string[] } {
  return ctx.db.transaction((tx): any => {
    const undo: string[] = [];
    return { ...write(tx, { ...ctx, onChange: (id) => undo.push(id) }), undo };
  });
}

/**
 * Takes back the given changes of the Trip, newest first and all or nothing. A field changed again
 * since then keeps its newer value; a deleted row comes back as it was. The Stops only go back
 * together: half of an old route and half of a newer one is no route, so that is refused.
 */
export function undoChanges(given: Ctx, tripId: string, ids: string[]) {
  given.db.transaction((tx) => {
    const taken = new Set(ids);
    // What undoing itself changes on the way isn't somebody's later change.
    const ctx: Ctx = {
      ...given,
      onChange: (id) => {
        taken.add(id);
        given.onChange?.(id);
      },
    };
    const changes = tx
      .select()
      .from(schema.change)
      .where(and(eq(schema.change.tripId, tripId), inArray(schema.change.id, ids)))
      .orderBy(desc(sql`rowid`))
      .all()
      .map((c) => asChange({ ...c, fields: c.fields ?? {} }));
    if (changes.length !== new Set(ids).size) throw new DomainError("notFound", "Change not found");

    const rowOf = (entity: Undoable, id: string) =>
      (entity === "idea"
        ? tx.select().from(schema.idea).where(eq(schema.idea.id, id)).get()
        : tx.select().from(TABLES[entity]).where(eq(TABLES[entity].id, id)).get()) as
        | (Record<string, unknown> & { id: string })
        | undefined;
    const aside = new Map<string, unknown>();
    const days = new Set<string>();

    // Which Legs a new order of the Stops adds follows from the route, so they aren't taken back one by one.
    const isAddedLeg = (c: (typeof changes)[number]) => c.entity === "leg" && c.action === "create";
    const undone = changes.filter((c) => !isAddedLeg(c));
    const movesDates = undone.some((c) => ["trip", "stop", "planEntry", "dayPlan"].includes(c.entity));
    const misplacedBefore = movesDates ? misplaced(tx, tripId) : 0;
    const added = new Set(undone.filter((c) => c.action === "create").map((c) => c.entityId));
    /** Changed since by a change not taken back too; a new place in the day's order doesn't count. */
    const changedLater = (entityId: string) =>
      tx
        .select()
        .from(schema.change)
        .where(and(eq(schema.change.tripId, tripId), eq(schema.change.entityId, entityId)))
        .all()
        .some(
          (c) =>
            !taken.has(c.id) &&
            !(c.action === "update" && Object.keys(c.fields ?? {}).every((key) => key === "position")),
        );

    for (const { entity, entityId, action, fields } of undone) {
      if (!(entity in TABLES) || (action === "create" && !CREATED.has(entity)))
        throw cantUndo(entity, action);
      if (action === "create" && !ctx.principal.canDelete)
        throw new DomainError("forbidden", "Taking back what was added deletes it, which is not allowed");
      if (action !== "update" || entity !== ONE_PER_DATE || !fields.date || aside.has(entityId)) continue;
      const row = rowOf(entity as Undoable, entityId);
      if (row?.date !== fields.date[1]) continue;
      aside.set(entityId, row!.date);
      tx.update(schema.dayPlan)
        .set({ date: `moving:${entityId}` })
        .where(eq(schema.dayPlan.id, entityId))
        .run();
    }

    const hasLeg = (leg: Record<string, unknown>) =>
      tx
        .select()
        .from(schema.leg)
        .where(eq(schema.leg.tripId, tripId))
        .all()
        .some((l) => l.fromStopId === (leg.fromStopId ?? null) && l.toStopId === (leg.toStopId ?? null));

    for (const { entity, entityId, action, fields } of undone) {
      const table = TABLES[entity as Undoable];
      const before = Object.fromEntries(Object.entries(fields).map(([key, [was]]) => [key, was]));
      if (action === "create") {
        const row = rowOf(entity as Undoable, entityId);
        if (!row) continue;
        // Something added since to what was added (a note, a Visit) would go with it.
        if (changedLater(entityId)) throw changedSince();
        if (entity === "idea") {
          const visits = tx
            .select()
            .from(schema.planEntry)
            .where(eq(schema.planEntry.ideaId, entityId))
            .all();
          if (visits.some((v) => !added.has(v.id))) throw changedSince();
          for (const visit of visits) days.add(visit.date);
          deleteIdeaRows(tx, ctx, tripId, row as never);
        } else {
          days.add(row.date as string);
          deleteRow(tx, ctx, tripId, "planEntry", schema.planEntry, row as never);
        }
        continue;
      }
      if (action === "delete") {
        if (rowOf(entity as Undoable, entityId)) continue;
        // Its Stops are connected by a newer Leg.
        if (entity === "leg" && hasLeg(before)) continue;
        const values = { ...before, id: entityId, ...("tripId" in table ? { tripId } : {}) };
        unlessTaken(() =>
          entity === "idea"
            ? insertIdea(tx, ctx, tripId, values as never)
            : insertRow(tx, ctx, tripId, entity as Entity, table, values as never),
        );
      } else {
        const found = rowOf(entity as Undoable, entityId);
        if (!found) {
          if (entity === "stop") throw changedSince();
          continue;
        }
        const row = aside.has(entityId) ? { ...found, date: aside.get(entityId) } : found;
        aside.delete(entityId);
        const mine = Object.entries(fields).filter(
          ([key, [, after]]) => JSON.stringify(row[key] ?? null) === JSON.stringify(after),
        );
        if (entity === "stop" && mine.length < Object.keys(fields).length) throw changedSince();
        const patch = Object.fromEntries(mine.map(([key]) => [key, before[key]]));
        unlessTaken(() =>
          entity === "idea"
            ? patchIdea(tx, ctx, tripId, row as Idea, patch)
            : patchRow(tx, ctx, tripId, entity as Entity, table, row as never, patch as never),
        );
      }
      if (entity === "planEntry") {
        for (const date of fields.date ?? [must(rowOf("planEntry", entityId), "Day Plan entry").date]) {
          if (typeof date === "string") days.add(date);
        }
      }
    }
    // A Stop added or a Trip shortened in the meantime can be in the way too.
    if (movesDates && misplaced(tx, tripId) > misplacedBefore) throw changedSince();
    if (undone.length < changes.length) syncLegs(tx, ctx, tripId);
    // Entries added in the meantime share the day with those that came back.
    for (const date of days) renumberDay(tx, ctx, tripId, date);
  });
}
