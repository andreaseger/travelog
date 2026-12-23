import type { Db } from "@travelog/domain/db";
import { eq, type InferInsertModel, type InferSelectModel } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { schema } from "@travelog/domain/db";
import type { Principal } from "../auth/principal.ts";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Either the database or an open transaction: both have the same query API. */
export type Q = Db | Tx;

/** What every service call needs: the database and who is acting. REST routes and MCP tools build it. */
export type Ctx = {
  db: Db;
  principal: Principal;
  /** Told the id of every change recorded, for a write that can be undone (see `undoable`). */
  onChange?: (changeId: string) => void;
};

export type ErrorKind = "notFound" | "invalid" | "conflict" | "forbidden";

/** An expected failure a caller can show: unknown id, a rule broken, an edit that clashes. */
export class DomainError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new DomainError("notFound", `${what} not found`);

export function must<T>(row: T | undefined | null, what: string): T {
  if (row == null) throw notFound(what);
  return row;
}

export type Entity =
  | "trip"
  | "destination"
  | "stop"
  | "stay"
  | "leg"
  | "legOption"
  | "legStopover"
  | "segment"
  | "idea"
  | "planEntry"
  | "dayPlan"
  | "todo"
  | "inboxItem"
  | "document";

/** Never in the history: bookkeeping, and the Trip's secret tokens (Co-editors read the history). */
const NOT_RECORDED = new Set(["id", "tripId", "createdAt", "updatedAt", "shareToken", "icsToken"]);

/** Records a create or delete with the row's fields (after resp. before), so nothing added is lost. */
export function recordSnapshot(
  q: Q,
  ctx: Ctx,
  tripId: string,
  entity: Entity,
  action: "create" | "delete",
  row: Record<string, unknown> & { id: string },
) {
  const fields: Record<string, [unknown, unknown]> = {};
  for (const [key, value] of Object.entries(row)) {
    if (NOT_RECORDED.has(key) || value === null || value === undefined) continue;
    fields[key] = action === "create" ? [null, value] : [value, null];
  }
  insertChange(q, ctx, tripId, entity, row.id, action, fields);
}

/**
 * Applies a partial update: only the fields that were sent and actually differ are written and
 * recorded (the field-level merge). Returns the changed fields; empty when nothing changed.
 */
export function changedFields<T extends Record<string, unknown>>(before: T, patch: Partial<T>): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(value)) out[key] = value;
  }
  return out;
}

export function recordUpdate<T extends Record<string, unknown>>(
  q: Q,
  ctx: Ctx,
  tripId: string,
  entity: Entity,
  id: string,
  before: T,
  changed: Partial<T>,
) {
  const keys = Object.keys(changed);
  if (keys.length === 0) return;
  const fields: Record<string, [unknown, unknown]> = {};
  for (const key of keys) fields[key] = [before[key] ?? null, changed[key] ?? null];
  insertChange(q, ctx, tripId, entity, id, "update", fields);
}

function insertChange(
  q: Q,
  ctx: Ctx,
  tripId: string,
  entity: Entity,
  entityId: string,
  action: "create" | "update" | "delete",
  fields: Record<string, [unknown, unknown]>,
) {
  const id = crypto.randomUUID();
  q.insert(schema.change)
    .values({
      id,
      tripId,
      entity,
      entityId,
      action,
      fields,
      actorType: ctx.principal.kind,
      actorId: ctx.principal.userId,
      actorName: ctx.principal.name,
      device: ctx.principal.device ?? null,
    })
    .run();
  ctx.onChange?.(id);
}

type Table = SQLiteTable & { id: SQLiteColumn };

/** Inserts a row and records its creation. */
export function insertRow<T extends Table>(
  q: Q,
  ctx: Ctx,
  tripId: string,
  entity: Entity,
  table: T,
  values: InferInsertModel<T>,
): InferSelectModel<T> {
  const row = q
    .insert(table)
    .values(values as never)
    .returning()
    .get() as InferSelectModel<T>;
  recordSnapshot(q, ctx, tripId, entity, "create", row as never);
  return row;
}

/** Writes only the sent fields that differ and records them; a patch that changes nothing writes nothing. */
export function patchRow<T extends Table>(
  q: Q,
  ctx: Ctx,
  tripId: string,
  entity: Entity,
  table: T,
  before: InferSelectModel<T> & { id: string },
  patch: Partial<InferInsertModel<T>>,
): InferSelectModel<T> {
  const changed = changedFields(before as Record<string, unknown>, patch as Record<string, unknown>);
  if (Object.keys(changed).length === 0) return before;
  const after = q
    .update(table)
    .set(changed as never)
    .where(eq(table.id, before.id))
    .returning()
    .get() as InferSelectModel<T>;
  recordUpdate(q, ctx, tripId, entity, before.id, before as Record<string, unknown>, changed);
  return after;
}

/** Deletes a row and records what it held. */
export function deleteRow<T extends Table>(
  q: Q,
  ctx: Ctx,
  tripId: string,
  entity: Entity,
  table: T,
  row: InferSelectModel<T> & { id: string },
) {
  q.delete(table).where(eq(table.id, row.id)).run();
  recordSnapshot(q, ctx, tripId, entity, "delete", row);
}
