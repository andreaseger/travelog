import { Link } from "@tanstack/react-router";
import { useState, type DragEvent, type ReactNode } from "react";
import { MarkShape, Menu, separated, TimeField } from "../../components/index.ts";
import { useDayPlan, useDaySettings, type DayPlan } from "../../data/day.ts";
import { dropDateAt } from "./dropDate.ts";
import { stopLink } from "../stop/links.ts";
import type { DayContext } from "./context.ts";
import { OutingsLine } from "./OutingsLine.tsx";
import { UntimedLegNotes } from "./LegNotes.tsx";
import { DayMissing } from "./DayMissing.tsx";
import { DayPlanList, DayTotals, dayInShort } from "./DayPlanList.tsx";
import { DayHeading } from "./DayHeading.tsx";
import { useDayTitle } from "./DayTitle.tsx";
import { useDayPicture } from "../pictures/useDayPicture.ts";
import { formatDuration } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import styles from "./day.module.css";

/** What dragging an Idea onto the Day Plan carries: its id. */
export const IDEA_TYPE = "application/x-travelog-idea";

/** The day's own start and end time (empty goes back to the Trip default). */
export function DaySettings({ plan, ctx }: { plan: DayPlan; ctx: DayContext }) {
  const settings = useDaySettings(ctx.tripId);
  const save = (field: "startTime" | "endTime", time: string) =>
    settings.mutate({ date: ctx.date, [field]: time || null });
  return (
    <fieldset className={styles.settings} aria-label="Start and end of this day">
      <TimeField
        label="Start"
        value={plan.settings.startTime}
        hint={plan.settings.startTime ? "This day only" : `Starts ${plan.start}`}
        onCommit={(time) => save("startTime", time)}
      />
      <TimeField
        label="End"
        value={plan.settings.endTime}
        hint="Warns when the day runs later"
        onCommit={(time) => save("endTime", time)}
      />
    </fieldset>
  );
}

/**
 * The full Day Plan of `ctx.date`: the day as the heading, then its rows with their Hops, warnings and
 * totals. An Idea dragged onto it is scheduled at its end; a Visit dragged out of it goes to the day it
 * is dropped on.
 */
export function DayPane({
  ctx,
  query,
  actions,
  search,
  nextUpKey,
  selectedId,
  onSelect,
  selectedStayId,
  onSelectStay,
  onDragChange,
  onDropIdea,
}: {
  ctx: DayContext;
  query: ReturnType<typeof useDayPlan>;
  actions: DayActions;
  /** The field to find places for the day, between its heading and its rows. */
  search?: ReactNode;
  nextUpKey?: string | null;
  selectedId: string | null;
  /** A Visit was picked, or its Hop, to change it. */
  onSelect: (key: string, hop?: boolean) => void;
  /** The Stay whose details are open, and what its rows open. */
  selectedStayId?: string | null;
  onSelectStay?: (stayId: string) => void;
  onDragChange: (dragging: boolean) => void;
  onDropIdea?: (ideaId: string) => void;
}) {
  const [dropping, setDropping] = useState(false);
  const [times, setTimes] = useState(false);
  const plan = query.data;
  const { date } = ctx;
  const title = useDayTitle(ctx);
  const picture = useDayPicture(ctx, plan);

  const onDragOver = (event: DragEvent) => {
    if (!onDropIdea || !event.dataTransfer.types.includes(IDEA_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDropping(true);
  };
  const onDrop = (event: DragEvent) => {
    setDropping(false);
    const id = event.dataTransfer.getData(IDEA_TYPE);
    if (!id || !onDropIdea) return;
    event.preventDefault();
    onDropIdea(id);
  };

  const pastEnd = plan?.warnings.find((w) => w.kind === "pastDayEnd");
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a drop target; the rows' buttons do the same
    <section
      aria-label="Day plan"
      className={styles.dayPane}
      data-dropping={dropping || undefined}
      onDragOver={onDragOver}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <div className={styles.cover}>{picture.cover}</div>
      <header className={styles.head}>
        {ctx.stop && ctx.destination ? (
          <Link {...stopLink(ctx.tripId, ctx.overview, ctx.stop.id, null)} className={styles.where}>
            {ctx.destination.name}
          </Link>
        ) : (
          <span className={styles.where}>{ctx.overview.trip.homeName}</span>
        )}
        <div className={styles.titleLine}>
          <DayHeading date={date} />
          {plan && (
            <Menu
              label="Actions for this day"
              items={[
                title.item,
                ...picture.item,
                {
                  id: "times",
                  label: times ? "Close start and end" : "Start and end of the day",
                  icon: "schedule",
                  onSelect: () => setTimes((open) => !open),
                },
              ]}
            />
          )}
        </div>
        {title.line}
        <p className={styles.headMeta}>
          {separated([
            ctx.day && `Day\u00a0${ctx.day.dayNumber}`,
            ctx.day?.isTravelDay && "Travel\u00a0Day",
            plan && dayInShort(plan),
          ])}
        </p>
        <OutingsLine tripId={ctx.tripId} overview={ctx.overview} date={date} />
        {plan && pastEnd && (
          <p role="alert" className={styles.warning}>
            <MarkShape status="conflict" size={11} />
            Runs {formatDuration(pastEnd.minutes)} past its end at {plan.settings.endTime}
          </p>
        )}
        {plan && times && <DaySettings plan={plan} ctx={ctx} />}
        {search && <div className={styles.search}>{search}</div>}
      </header>
      {plan ? (
        <>
          <UntimedLegNotes overview={ctx.overview} date={date} />
          <DayPlanList
            plan={plan}
            ctx={ctx}
            actions={actions}
            nextUpKey={nextUpKey}
            selectedId={selectedId}
            onSelect={onSelect}
            selectedStayId={selectedStayId}
            onSelectStay={onSelectStay}
            onChangeHop={(key) => onSelect(key, true)}
            onDragChange={onDragChange}
            onDropOnDay={(item, point) => {
              const to = dropDateAt(point);
              if (!to || to === date) return false;
              actions.moveTo(item, to);
              return true;
            }}
            label={`Day Plan, ${ctx.dayName(date)}`}
          />
          <DayTotals plan={plan} />
        </>
      ) : (
        <DayMissing ctx={ctx} query={query} />
      )}
    </section>
  );
}
