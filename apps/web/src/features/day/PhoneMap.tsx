import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  SHEET_PEEK_HEIGHT,
  Sheet,
  VisitRow,
  type IdeaCategory,
  type SheetDetent,
} from "../../components/index.ts";
import { useDayPlan } from "../../data/day.ts";
import { TripFrame } from "../TripFrame.tsx";
import { DayMap } from "./DayMap.tsx";
import { usePhonePager } from "./PhoneDay.tsx";
import { categoryLabel, type DayContext } from "./context.ts";
import { formatDuration, isVisit, nowMinutes, pickNextUp } from "./plan.ts";
import styles from "./day.module.css";
import { separated } from "../../components/Separated.tsx";
import { useWaitingIds } from "../../data/offline.ts";

/**
 * The phone's Map tab: the selected day (today by default) full-bleed, with the day pager and a
 * bottom sheet listing its Visits. Picking a row selects its marker, and the other way round.
 */
export function PhoneMap({ ctx }: { ctx: DayContext }) {
  const { tripId, date } = ctx;
  const navigate = useNavigate();
  const plan = useDayPlan(tripId, date).data;
  const go = (to: string) =>
    void navigate({
      to: "/trips/$tripId/map",
      params: { tripId },
      search: to === ctx.today ? {} : { date: to },
    });
  const pager = usePhonePager(ctx, go);
  const [selection, setSelection] = useState<{ date: string; id: string } | null>(null);
  const selectedId = selection?.date === date ? selection.id : null;
  // The map is what this tab is for: the sheet starts low, and the markers are fitted above it.
  const [detent, setDetent] = useState<SheetDetent>("peek");
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedId) return;
    list.current
      ?.querySelector(`[data-key="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const waiting = useWaitingIds();
  const visits = plan?.items.filter(isVisit) ?? [];
  const next = plan && date === ctx.today ? pickNextUp(plan.items, nowMinutes(ctx.timeZone)) : null;
  const dayLabel = ctx.dayName(date).split(" · ")[0]!;

  const content = (
    <>
      {plan && (
        <DayMap
          plan={plan}
          ctx={ctx}
          nextUpKey={next?.key}
          fitPadding={{ bottom: SHEET_PEEK_HEIGHT }}
          selectedId={selectedId}
          onSelect={(id) => {
            if (id.startsWith("stay:")) return;
            setSelection({ date, id });
            if (detent === "peek") setDetent("half");
          }}
        />
      )}
      <Sheet
        modal={false}
        placement="bottom"
        title={`${dayLabel} · ${visits.length} ${visits.length === 1 ? "Visit" : "Visits"}`}
        detent={detent}
        onDetentChange={setDetent}
      >
        <div ref={list} className={styles.sheetList}>
          {visits.map((item, i) => {
            const idea = item.entry.idea!;
            return (
              <div key={item.key} data-key={item.key}>
                <VisitRow
                  time={item.arrive}
                  stop={ctx.stopNumber}
                  category={idea.category as IdeaCategory}
                  name={`${i + 1}. ${idea.name}`}
                  local={ctx.localOf(item.entry)}
                  meta={separated([
                    categoryLabel(idea.category),
                    formatDuration(item.entry.durationMin ?? idea.durationMin),
                  ])}
                  anchor={!!item.anchor}
                  waiting={waiting.has(item.key)}
                  state={
                    item.entry.status === "done"
                      ? "done"
                      : item.entry.status === "skipped"
                        ? "skipped"
                        : item.key === next?.key
                          ? "nextUp"
                          : "default"
                  }
                  selected={selectedId === item.key}
                  onSelect={() => setSelection(selectedId === item.key ? null : { date, id: item.key })}
                />
              </div>
            );
          })}
          {plan && visits.length === 0 && <p className={styles.muted}>No Visits planned for this day.</p>}
        </div>
      </Sheet>
      {pager.sheet}
    </>
  );

  return (
    <TripFrame
      tripId={tripId}
      view="days"
      list={content}
      phone={{
        tab: "map",
        title: `${dayLabel} · ${ctx.destination?.name ?? ctx.overview.trip.homeName}`,
        pager: pager.pager,
        fullBleed: true,
        content,
      }}
    />
  );
}
