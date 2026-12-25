import type { Db } from "@travelog/domain/db";
import type { Ctx, Q } from "./core.ts";
import { addEntry } from "./days.ts";
import { createIdea } from "./ideas.ts";
import type { EntriesCreate, IdeasCreate, In } from "./inputs.ts";
import { undoable } from "./undo.ts";

// Writes of many rows at once, for an agent bringing in a whole Trip: one transaction, all or none,
// through the same services as a single write (each of which runs in a savepoint inside it). The
// answer has the changes that undo it.

/** The services' own transactions become savepoints of the one that is open. */
export const within = (ctx: Ctx, tx: Q): Ctx => ({ ...ctx, db: tx as Db });

/** Creates Ideas, each with the Visits that schedule it. */
export function createIdeas(ctx: Ctx, tripId: string, input: In<typeof IdeasCreate>) {
  return undoable(ctx, (tx, ctx) => {
    const inner = within(ctx, tx);
    return {
      ideas: input.ideas.map(({ visits = [], ...fields }) => {
        const idea = createIdea(inner, tripId, fields);
        return {
          id: idea.id,
          name: idea.name,
          visits: visits.map(({ date, ...visit }) => {
            const entry = addEntry(inner, tripId, date, { ...visit, kind: "visit", ideaId: idea.id });
            return { id: entry.id, date: entry.date, position: entry.position };
          }),
        };
      }),
    };
  });
}

/** Appends Visits and notes to one date's Day Plan in the order given. */
export function addEntries(ctx: Ctx, tripId: string, date: string, input: In<typeof EntriesCreate>) {
  return undoable(ctx, (tx, ctx) => {
    const inner = within(ctx, tx);
    return { entries: input.entries.map((entry) => addEntry(inner, tripId, date, entry)) };
  });
}
