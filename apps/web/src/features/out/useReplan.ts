import { useToast } from "../../components/index.ts";
import {
  useAddVisit,
  useDayPlan,
  useMoveVisit,
  useRemoveEntry,
  type DestinationIdea,
} from "../../data/day.ts";
import type { DayContext } from "../day/context.ts";
import { orderOf } from "../day/plan.ts";

type Badge = Pick<DestinationIdea["visits"][number], "entryId" | "date">;

/** Putting an Idea on a day, whatever it was before, and taking it off: one call each, with Undo. */
export function useReplan(ctx: DayContext) {
  const { tripId, date } = ctx;
  const toast = useToast();
  const plan = useDayPlan(tripId, date).data;
  const addVisit = useAddVisit(tripId);
  const moveVisit = useMoveVisit(tripId);
  const removeEntry = useRemoveEntry(tripId);
  /** The order to put back on Undo, known for the day shown. */
  const orderOn = (day: string) => (plan && day === date ? orderOf(plan) : undefined);

  return {
    /** Plans the Idea for a day, or moves its Visit there. */
    planFor(idea: Pick<DestinationIdea, "id" | "name">, visit: Badge | null, to: string) {
      if (!visit) {
        const id = crypto.randomUUID();
        addVisit.mutate({ date: to, visit: { id, ideaId: idea.id } });
        toast.undoable(`${idea.name} added to ${ctx.dayName(to)}`, () =>
          removeEntry.mutate({ id, date: to }),
        );
        return;
      }
      if (visit.date === to) return;
      const { entryId: id, date: from } = visit;
      const restore = orderOn(from);
      moveVisit.mutate({ id, from, to });
      toast.undoable(`${idea.name} moved to ${ctx.dayName(to)}`, () =>
        moveVisit.mutate({ id, from: to, to: from, restore }),
      );
    },
    unplan(idea: Pick<DestinationIdea, "id" | "name">, visit: Badge) {
      const restore = orderOn(visit.date);
      removeEntry.mutate({ id: visit.entryId, date: visit.date });
      toast.undoable(`${idea.name} is back with the unplanned Ideas`, () =>
        addVisit.mutate({ date: visit.date, visit: { id: visit.entryId, ideaId: idea.id }, restore }),
      );
    },
  };
}
