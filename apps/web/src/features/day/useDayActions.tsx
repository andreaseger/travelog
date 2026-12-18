import { useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "../../components/index.ts";
import {
  useAddVisit,
  useMoveVisit,
  useRemoveEntry,
  useReorderDay,
  useSetStatus,
  type DayPlan,
  type DestinationIdea,
} from "../../data/day.ts";
import type { DayContext } from "./context.ts";
import { MoveSheet } from "./MoveSheet.tsx";
import { changedTimes, movedKeys, orderOf, recomputePlan, type VisitItem } from "./plan.ts";
import { ShowDriver, type DriverPlace } from "./ShowDriver.tsx";

/** How long a time a reorder changed stays marked. */
const CHANGED_MS = 3000;

export type DayActions = ReturnType<typeof useDayActions>;

/**
 * Everything a Day Plan screen does to its Visits, with the toasts (and Undo) and the overlays
 * they open: the move sheet and Show driver. Render `overlays` once on the screen.
 */
export function useDayActions(ctx: DayContext, plan: DayPlan | undefined) {
  const { tripId, date } = ctx;
  const toast = useToast();
  const setStatus = useSetStatus(tripId);
  const reorderDay = useReorderDay(tripId);
  const moveVisit = useMoveVisit(tripId);
  const removeEntry = useRemoveEntry(tripId);
  const addVisit = useAddVisit(tripId);
  const [moving, setMoving] = useState<VisitItem | null>(null);
  const [driver, setDriver] = useState<DriverPlace | null>(null);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const nameOf = (item: VisitItem) => item.entry.idea?.name ?? item.entry.note ?? "Entry";

  const reorder = (keys: string[]) => {
    if (!plan) return;
    setChanged(new Set(changedTimes(plan, recomputePlan(plan, { keys }))));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setChanged(new Set()), CHANGED_MS);
    reorderDay.mutate({ date, ids: keys, moved: movedKeys(orderOf(plan), keys) });
  };

  const moveBy = (item: VisitItem, delta: number) => {
    if (!plan) return;
    const keys = orderOf(plan);
    const from = keys.indexOf(item.key);
    const to = from + delta;
    // Leaving and coming back to the Stay frame the day; nothing moves past them.
    if (to < 0 || to >= keys.length || keys[to] === "stay:start" || keys[to] === "stay:end") return;
    keys.splice(from, 1);
    keys.splice(to, 0, item.key);
    reorder(keys);
  };

  const moveTo = (item: VisitItem, to: string) => {
    if (!plan || to === date) return;
    const restore = orderOf(plan);
    setMoving(null);
    moveVisit.mutate({ id: item.entry.id, from: date, to });
    toast.undoable(`${nameOf(item)} moved to ${ctx.dayName(to)}`, () =>
      moveVisit.mutate({ id: item.entry.id, from: to, to: date, restore }),
    );
  };

  const remove = (item: VisitItem) => {
    if (!plan) return;
    const restore = orderOf(plan);
    const { entry } = item;
    setMoving(null);
    removeEntry.mutate({ id: entry.id, date });
    if (!entry.ideaId) return;
    const ideaId = entry.ideaId;
    toast.undoable(`${nameOf(item)} is back with the unscheduled Ideas`, () =>
      addVisit.mutate({
        date,
        restore,
        visit: {
          id: entry.id,
          ideaId,
          anchorTime: entry.anchorTime,
          durationMin: entry.durationMin,
          hopMode: entry.hopMode,
          hopMinutes: entry.hopMinutes,
        },
      }),
    );
  };

  const status = (item: VisitItem, next: "planned" | "done" | "skipped") => {
    const before = item.entry.status;
    setStatus(item.entry.id, date, next);
    if (next === "skipped")
      toast.undoable(`${nameOf(item)} skipped`, () => setStatus(item.entry.id, date, before));
  };

  /** Schedules an Idea at the end of the day. */
  const add = (idea: Pick<DestinationIdea, "id" | "name">) => {
    const id = crypto.randomUUID();
    addVisit.mutate({ date, visit: { id, ideaId: idea.id } });
    toast.undoable(`${idea.name} added to ${ctx.dayName(date)}`, () => removeEntry.mutate({ id, date }));
  };

  const showDriver = (item: VisitItem) => {
    const idea = item.entry.idea;
    if (!idea) return;
    setDriver({
      name: idea.name,
      localName: idea.localName,
      lang: ctx.langOf(idea.destinationId),
      address: idea.address,
    });
  };

  const overlays: ReactNode = (
    <>
      <MoveSheet
        ctx={ctx}
        name={moving ? nameOf(moving) : ""}
        open={!!moving}
        onClose={() => setMoving(null)}
        onMove={(to) => moving && moveTo(moving, to)}
        onUnschedule={() => moving && remove(moving)}
      />
      <ShowDriver place={driver} onClose={() => setDriver(null)} />
    </>
  );

  return {
    add,
    reorder,
    moveBy,
    moveTo,
    remove,
    status,
    openMove: setMoving,
    showDriver,
    showDriverFor: setDriver,
    changed,
    overlays,
  };
}
