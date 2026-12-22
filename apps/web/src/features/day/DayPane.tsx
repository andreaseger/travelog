import { useState, type DragEvent } from "react";
import { Banner, LabelTab, TextField } from "../../components/index.ts";
import { useDayPlan, useDaySettings, type DayPlan } from "../../data/day.ts";
import { dropDateAt } from "./dropDate.ts";
import type { DayContext } from "./context.ts";
import { AddDayTrip, DayTripsLine } from "./DayTripsLine.tsx";
import { UntimedLegNotes } from "./LegNotes.tsx";
import { DayMissing } from "./DayMissing.tsx";
import { DayPlanList, DayTotals } from "./DayPlanList.tsx";
import { formatDuration, longDate } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import styles from "./day.module.css";

/** What dragging an Idea onto the Day Plan carries: its id. */
export const IDEA_TYPE = "application/x-travelog-idea";

/** The day's own start and end time (empty goes back to the Trip default), and marking a Day Trip. */
function DaySettings({ plan, ctx }: { plan: DayPlan; ctx: DayContext }) {
  const settings = useDaySettings(ctx.tripId);
  const save = (field: "startTime" | "endTime", value: string) => {
    const next = value || null;
    if (next !== plan.settings[field]) settings.mutate({ date: ctx.date, [field]: next });
  };
  return (
    <details className={styles.settings}>
      <summary>Day settings</summary>
      <div className={styles.fieldPair}>
        <TextField
          key={`start-${plan.settings.startTime}`}
          label="Start"
          type="time"
          mono
          defaultValue={plan.settings.startTime ?? ""}
          hint={plan.settings.startTime ? "This day only" : `Starts ${plan.start}`}
          onBlur={(event) => save("startTime", event.target.value)}
        />
        <TextField
          key={`end-${plan.settings.endTime}`}
          label="End"
          type="time"
          mono
          defaultValue={plan.settings.endTime ?? ""}
          hint="Warns when the day runs later"
          onBlur={(event) => save("endTime", event.target.value)}
        />
      </div>
      <AddDayTrip ctx={ctx} />
    </details>
  );
}

/**
 * The full Day Plan of `ctx.date`: its rows with their Hops, warnings, totals and the day's own
 * settings. An Idea dragged onto it is scheduled at its end; a Visit dragged out of it goes to the
 * day it is dropped on.
 */
export function DayPane({
  ctx,
  query,
  actions,
  phone,
  nextUpKey,
  selectedId,
  onSelect,
  onDragChange,
  onDropIdea,
}: {
  ctx: DayContext;
  query: ReturnType<typeof useDayPlan>;
  actions: DayActions;
  phone?: boolean;
  nextUpKey?: string | null;
  selectedId: string | null;
  /** A Visit was picked, or its Hop, to change it. */
  onSelect: (key: string, hop?: boolean) => void;
  onDragChange: (dragging: boolean) => void;
  onDropIdea?: (ideaId: string) => void;
}) {
  const [dropping, setDropping] = useState(false);
  const plan = query.data;
  const { date } = ctx;
  if (!plan) return <DayMissing ctx={ctx} query={query} />;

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

  const pastEnd = plan.warnings.find((w) => w.kind === "pastDayEnd");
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
      <div className={styles.planHead}>
        <LabelTab>{date === ctx.today ? "Today" : "Day plan"}</LabelTab>
        <h2 className={styles.paneTitle}>
          {ctx.dayName(date).split(" · ")[0]} · {longDate(date)}
        </h2>
        <DayTotals plan={plan} />
        <DayTripsLine ctx={ctx} />
      </div>
      <UntimedLegNotes overview={ctx.overview} date={date} />
      {pastEnd && (
        <Banner tone="conflict">
          The day runs {formatDuration(pastEnd.minutes)} past its end time {plan.settings.endTime}.
        </Banner>
      )}
      <DayPlanList
        plan={plan}
        ctx={ctx}
        actions={actions}
        phone={phone}
        nextUpKey={nextUpKey}
        selectedId={selectedId}
        onSelect={onSelect}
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
      <DaySettings plan={plan} ctx={ctx} />
    </section>
  );
}
