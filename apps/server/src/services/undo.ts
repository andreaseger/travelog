import { schema } from "@travelog/domain/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { type Ctx, DomainError, type Entity, insertRow, must, patchRow, type Q } from "./core.ts";
import { renumberDay } from "./days.ts";
import { syncLegs } from "./route.ts";

// Undo for writes that touch many rows at once: the history already has what every field was, so
// taking back a write is applying its changes the other way round. Undoing is a change like any
// other and lands in the history too.

/** What bulk writes change or delete, by its name in the history. */
const TABLES = {
  stop: schema.stop,
  stay: schema.stay,
  leg: schema.leg,
  legOption: schema.legOption,
  legStopover: schema.legStopover,
  segment: schema.segment,
  planEntry: schema.planEntry,
  dayPlan: schema.dayPlan,
} satisfies Partial<Record<Entity, unknown>>;
type Undoable = keyof typeof TABLES;

/** One row per date: these step aside before their dates change back, so two days can swap. */
const ONE_PER_DATE = "dayPlan";

/** Runs a write in a transaction and returns its result with the changes that undo it. */
export function undoable<T extends object>(ctx: Ctx, write: (q: Q, ctx: Ctx) => T): T & { undo: string[] } {
  return ctx.db.transaction((tx): any => {
    const undo: string[] = [];
    return { ...write(tx, { ...ctx, onChange: (id) => undo.push(id) }), undo };
  });
}

/**
 * Takes back the given changes of the Trip, newest first and all or nothing. A field changed again
 * since then keeps its newer value; a deleted row comes back as it was.
 */
export function undoChanges(ctx: Ctx, tripId: string, ids: string[]) {
  ctx.db.transaction((tx) => {
    const changes = tx
      .select()
      .from(schema.change)
      .where(and(eq(schema.change.tripId, tripId), inArray(schema.change.id, ids)))
      .orderBy(desc(sql`rowid`))
      .all()
      .map((c) => ({ ...c, fields: c.fields ?? {} }));
    if (changes.length !== new Set(ids).size) throw new DomainError("notFound", "Change not found");

    const rowOf = (entity: Undoable, id: string) =>
      tx.select().from(TABLES[entity]).where(eq(TABLES[entity].id, id)).get() as
        | (Record<string, unknown> & { id: string })
        | undefined;
    const aside = new Map<string, unknown>();
    const days = new Set<string>();

    // Which Legs a new order of the Stops adds follows from the route, so they aren't taken back one by one.
    const isAddedLeg = (c: (typeof changes)[number]) => c.entity === "leg" && c.action === "create";
    const undone = changes.filter((c) => !isAddedLeg(c));

    for (const { entity, entityId, action, fields } of undone) {
      if (!(entity in TABLES) || action === "create")
        throw new DomainError("invalid", "This can't be undone");
      if (action !== "update" || entity !== ONE_PER_DATE || !fields.date || aside.has(entityId)) continue;
      const row = rowOf(entity as Undoable, entityId);
      if (row?.date !== fields.date[1]) continue;
      aside.set(entityId, row!.date);
      tx.update(schema.dayPlan)
        .set({ date: `moving:${entityId}` })
        .where(eq(schema.dayPlan.id, entityId))
        .run();
    }

    for (const { entity, entityId, action, fields } of undone) {
      const table = TABLES[entity as Undoable];
      const before = Object.fromEntries(Object.entries(fields).map(([key, [was]]) => [key, was]));
      if (action === "delete") {
        if (rowOf(entity as Undoable, entityId)) continue;
        const values = { ...before, id: entityId, ...("tripId" in table ? { tripId } : {}) };
        try {
          insertRow(tx, ctx, tripId, entity as Entity, table, values as never);
        } catch (error) {
          if (!/FOREIGN KEY|UNIQUE/i.test(`${String(error)} ${String((error as Error).cause)}`)) throw error;
          throw new DomainError("conflict", "This can't be undone any more: the Trip has changed since then");
        }
      } else {
        const found = rowOf(entity as Undoable, entityId);
        if (!found) continue;
        const row = aside.has(entityId) ? { ...found, date: aside.get(entityId) } : found;
        aside.delete(entityId);
        const patch = Object.fromEntries(
          Object.entries(fields)
            .filter(([key, [, after]]) => JSON.stringify(row[key] ?? null) === JSON.stringify(after))
            .map(([key]) => [key, before[key]]),
        );
        patchRow(tx, ctx, tripId, entity as Entity, table, row as never, patch as never);
      }
      if (entity === "planEntry") {
        for (const date of fields.date ?? [must(rowOf("planEntry", entityId), "Day Plan entry").date]) {
          if (typeof date === "string") days.add(date);
        }
      }
    }
    if (undone.length < changes.length) syncLegs(tx, ctx, tripId);
    // Entries added in the meantime share the day with those that came back.
    for (const date of days) renumberDay(tx, ctx, tripId, date);
  });
}
