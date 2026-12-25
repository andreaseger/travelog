import { useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "../../components/index.ts";
import {
  useAddVisit,
  useMoveVisit,
  useRemoveEntry,
  useReorderDay,
  useSetStatus,
  type DayPlan,
} from "../../data/day.ts";
import type { DayContext } from "./context.ts";
import { MoveSheet } from "./MoveSheet.tsx";
import { changedTimes, isEntry, isFrame, movedKeys, orderOf, recomputePlan, type VisitItem } from "./plan.ts";
import { VisitSheet } from "./VisitSheet.tsx";
import { ShowDriver, type DriverPlace } from "./ShowDriver.tsx";

/** How long a time a reorder changed stays marked. */
const CHANGED_MS = 3000;

export type DayActions = Omit<ReturnType<typeof useDayActions>, "overlays">;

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
  const [sheet, setSheet] = useState<{ key: string; nextUp: boolean; edit?: boolean } | null>(null);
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
    // Leaving or landing and coming back to the Stay frame the day; nothing moves past them.
    if (to < 0 || to >= keys.length || isFrame(plan.items[to]!)) return;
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
    toast.undoable(`${nameOf(item)} is back with the Ideas without a day`, () =>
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
          dayTripFromId: entry.dayTripFromId,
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

  const showDriver = (item: VisitItem) => {
    const idea = item.entry.idea;
    if (!idea) return;
    setDriver({
      name: idea.name,
      localName: idea.localName,
      lang: ctx.langOf(idea),
      address: idea.address,
    });
  };

  const act = {
    reorder,
    moveBy,
    moveTo,
    remove,
    status,
    openMove: setMoving,
    /** The phone's sheet with everything to do with one entry. */
    openSheet: (item: VisitItem, nextUp = false) => setSheet({ key: item.key, nextUp }),
    /** The same sheet, on the Visit's details. */
    openEdit: (item: VisitItem) => setSheet({ key: item.key, nextUp: false, edit: true }),
    showDriver,
    showDriverFor: setDriver,
    changed,
  };
  // It follows the plan: gone from this day, gone from the screen.
  const inSheet = sheet && plan?.items.filter(isEntry).find((i) => i.key === sheet.key);

  const overlays: ReactNode = (
    <>
      {plan && sheet && inSheet && (
        <VisitSheet
          key={sheet.key}
          item={inSheet}
          plan={plan}
          ctx={ctx}
          actions={act}
          nextUp={sheet.nextUp}
          edit={sheet.edit}
          onClose={() => setSheet(null)}
        />
      )}
      <MoveSheet
        ctx={ctx}
        name={moving ? nameOf(moving) : ""}
        hours={moving?.entry.idea?.hours}
        open={!!moving}
        onClose={() => setMoving(null)}
        onMove={(to) => moving && moveTo(moving, to)}
        onUnschedule={() => moving && remove(moving)}
      />
      <ShowDriver place={driver} onClose={() => setDriver(null)} />
    </>
  );

  return { ...act, overlays };
}
