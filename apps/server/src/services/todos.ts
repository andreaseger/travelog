import { schema } from "@travelog/domain/db";
import { resolveDueDate } from "@travelog/domain/rules";
import { and, asc, desc, eq } from "drizzle-orm";
import { type Ctx, DomainError, deleteRow, insertRow, must, patchRow, type Q } from "./core.ts";
import { insertIdea } from "./idea-rows.ts";
import { getIdea } from "./ideas.ts";
import type { In, InboxConvert, InboxCreate, InboxPatch, TodoCreate, TodoPatch } from "./inputs.ts";
import { getDestination } from "./route.ts";
import { getTrip, loadRoute, routeTodos } from "./trips.ts";

// To-dos

function getTodo(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.todo)
    .where(and(eq(schema.todo.id, id), eq(schema.todo.tripId, tripId)))
    .get();
  return must(row, "To-do");
}

/** Manual To-dos with their resolved due date, and the To-dos the route generates. */
export function listTodos(ctx: Ctx, tripId: string) {
  const route = loadRoute(ctx.db, tripId);
  const manual = ctx.db
    .select()
    .from(schema.todo)
    .where(eq(schema.todo.tripId, tripId))
    .orderBy(asc(schema.todo.createdAt))
    .all()
    .map((todo) => ({ ...todo, due: resolveDueDate(todo, route.trip), done: todo.doneAt !== null }));
  return { manual, generated: routeTodos(ctx.db, route) };
}

function toRow(input: Omit<In<typeof TodoPatch>, "done">) {
  // A fixed and a relative due date exclude each other: setting one clears the other.
  if (input.dueRelative) return { ...input, dueDate: null };
  if (input.dueDate) return { ...input, dueRelative: null };
  return input;
}

export function createTodo(ctx: Ctx, tripId: string, input: In<typeof TodoCreate>) {
  return ctx.db.transaction((tx) => {
    getTrip(tx, tripId);
    return insertRow(tx, ctx, tripId, "todo", schema.todo, { ...toRow(input), title: input.title, tripId });
  });
}

export function updateTodo(ctx: Ctx, tripId: string, id: string, patch: In<typeof TodoPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getTodo(tx, tripId, id);
    const { done, ...rest } = patch;
    const doneAt = done === undefined ? undefined : done ? (before.doneAt ?? new Date().toISOString()) : null;
    return patchRow(tx, ctx, tripId, "todo", schema.todo, before, { ...toRow(rest), doneAt });
  });
}

export function deleteTodo(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) => deleteRow(tx, ctx, tripId, "todo", schema.todo, getTodo(tx, tripId, id)));
}

// Inbox

function getInboxItem(q: Q, tripId: string, id: string) {
  const row = q
    .select()
    .from(schema.inboxItem)
    .where(and(eq(schema.inboxItem.id, id), eq(schema.inboxItem.tripId, tripId)))
    .get();
  return must(row, "Inbox item");
}

export function listInbox(ctx: Ctx, tripId: string) {
  return ctx.db
    .select()
    .from(schema.inboxItem)
    .where(eq(schema.inboxItem.tripId, tripId))
    .orderBy(desc(schema.inboxItem.createdAt))
    .all();
}

export function createInboxItem(ctx: Ctx, tripId: string, input: In<typeof InboxCreate>) {
  if (!input.url && !input.title && !input.text) {
    throw new DomainError("invalid", "An Inbox item needs a link, a title or some text");
  }
  return ctx.db.transaction((tx) => {
    getTrip(tx, tripId);
    if (input.destinationHintId) getDestination(tx, tripId, input.destinationHintId);
    return insertRow(tx, ctx, tripId, "inboxItem", schema.inboxItem, { ...input, tripId });
  });
}

export function updateInboxItem(ctx: Ctx, tripId: string, id: string, patch: In<typeof InboxPatch>) {
  return ctx.db.transaction((tx) => {
    const before = getInboxItem(tx, tripId, id);
    if (patch.destinationHintId) getDestination(tx, tripId, patch.destinationHintId);
    return patchRow(tx, ctx, tripId, "inboxItem", schema.inboxItem, before, patch);
  });
}

export function deleteInboxItem(ctx: Ctx, tripId: string, id: string) {
  ctx.db.transaction((tx) =>
    deleteRow(tx, ctx, tripId, "inboxItem", schema.inboxItem, getInboxItem(tx, tripId, id)),
  );
}

/**
 * Turns an Inbox item into an Idea and marks the item converted. Without a location it is kept with
 * the item's Destination hint, unless the input says otherwise. Name, link and text come from the
 * item unless the input sets them.
 */
export function convertInboxItem(ctx: Ctx, tripId: string, id: string, input: In<typeof InboxConvert>) {
  return ctx.db.transaction((tx) => {
    const item = getInboxItem(tx, tripId, id);
    if (item.convertedIdeaId) {
      throw new DomainError("conflict", "This Inbox item is already an Idea");
    }
    const { ideaId, destinationId: chosen, ...fields } = input;
    const located = fields.lat != null && fields.lng != null;
    const destinationId = chosen !== undefined ? chosen : located ? null : item.destinationHintId;
    if (destinationId) getDestination(tx, tripId, destinationId);
    const idea = insertIdea(tx, ctx, tripId, {
      id: ideaId,
      destinationId,
      name: fields.name ?? item.title ?? item.url ?? item.text!.slice(0, 80),
      notes: fields.notes ?? item.text ?? "",
      links: fields.links ?? (item.url ? [item.url] : []),
      ...fields,
    });
    patchRow(tx, ctx, tripId, "inboxItem", schema.inboxItem, item, { convertedIdeaId: idea.id });
    return { item: getInboxItem(tx, tripId, id), idea: getIdea(tx, tripId, idea.id) };
  });
}
