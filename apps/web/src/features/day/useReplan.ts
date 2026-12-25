import { useToast } from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import { useAddVisit, useMoveVisit, useRemoveEntry, type DayPlan } from "../../data/day.ts";
import type { DayContext } from "./context.ts";
import { isEntry, orderOf } from "./plan.ts";

type Badge = Pick<Idea["visits"][number], "entryId" | "date">;

/**
 * Putting an Idea on a day, whatever it was before, and taking it off: one call each, with Undo.
 * `plan` is the Day Plan shown, if any, whose order an Undo puts back. What goes on that day comes
 * right behind the entry `after`, or at its end.
 */
export function useReplan(ctx: DayContext, plan: DayPlan | undefined, after?: string) {
  const { tripId, date } = ctx;
  const toast = useToast();
  const addVisit = useAddVisit(tripId);
  const moveVisit = useMoveVisit(tripId);
  const removeEntry = useRemoveEntry(tripId);
  /** The order to put back on Undo, known for the day shown. */
  const orderOn = (day: string) => (plan && day === date ? orderOf(plan) : undefined);

  /** The order of the day shown with an entry in its place; undefined where it goes at the end. */
  const orderWith = (id: string, day: string) => {
    const keys = orderOn(day)?.filter((key) => key !== id);
    const at = keys && after ? keys.indexOf(after) : -1;
    return at < 0 ? undefined : keys!.toSpliced(at + 1, 0, id);
  };

  /** Adds a Visit to a day. `undo` replaces taking just that Visit off again. */
  const schedule = (idea: Pick<Idea, "id" | "name">, to: string, undo?: () => void) => {
    const id = crypto.randomUUID();
    addVisit.mutate({ date: to, visit: { id, ideaId: idea.id }, restore: orderWith(id, to) });
    toast.undoable(
      `${idea.name} added to ${ctx.dayName(to)}`,
      undo ?? (() => removeEntry.mutate({ id, date: to })),
    );
  };

  return {
    schedule,
    /** Plans the Idea for a day, or moves its Visit there. */
    planFor(idea: Pick<Idea, "id" | "name">, visit: Badge | null, to: string) {
      if (!visit) return schedule(idea, to);
      if (visit.date === to) return;
      const { entryId: id, date: from } = visit;
      const restore = orderOn(from);
      moveVisit.mutate({ id, from, to, restore: orderWith(id, to) });
      toast.undoable(`${idea.name} moved to ${ctx.dayName(to)}`, () =>
        moveVisit.mutate({ id, from: to, to: from, restore }),
      );
    },
    unplan(idea: Pick<Idea, "id" | "name">, visit: Badge) {
      const restore = orderOn(visit.date);
      const entry = plan?.items.filter(isEntry).find((i) => i.key === visit.entryId)?.entry;
      removeEntry.mutate({ id: visit.entryId, date: visit.date });
      toast.undoable(`${idea.name} taken off ${ctx.dayName(visit.date)}`, () =>
        addVisit.mutate({
          date: visit.date,
          visit: { id: visit.entryId, ideaId: idea.id, dayTripFromId: entry?.dayTripFromId },
          restore,
        }),
      );
    },
  };
}
