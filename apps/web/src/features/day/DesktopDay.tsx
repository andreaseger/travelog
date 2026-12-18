import { useQueries } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type DragEvent } from "react";
import { Banner, EmptyState, LabelTab, TextField } from "../../components/index.ts";
import { ideasQuery, useDayPlan, useDaySettings, type DayPlan } from "../../data/day.ts";
import { TripFrame } from "../TripFrame.tsx";
import { useTripScriptFonts, type DayContext } from "./context.ts";
import { DayMap } from "./DayMap.tsx";
import { DayPlanList, DayTotals } from "./DayPlanList.tsx";
import { dropDateAt, DayStrip } from "./DayStrip.tsx";
import { formatDuration, isEntry, longDate, nowMinutes, pickNextUp } from "./plan.ts";
import { useDayActions } from "./useDayActions.tsx";
import { IdeaDetail, IdeaDrawer, VisitDetail } from "./VisitDetail.tsx";
import styles from "./day.module.css";

const IDEA_TYPE = "application/x-travelog-idea";

/** The day's own start and end time; empty goes back to the Trip default. */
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
    </details>
  );
}

/**
 * Desktop Day Plans: the day strip of the current Stop, the Day Plan with its Hops and the
 * drawer of unscheduled Ideas, the map of the day, and the selected Visit's details.
 */
export function DesktopDay({ ctx }: { ctx: DayContext }) {
  const { tripId, date } = ctx;
  useTripScriptFonts(ctx.overview);
  const navigate = useNavigate();
  const query = useDayPlan(tripId, date);
  const plan = query.data;
  const ideaQueries = useQueries({ queries: ctx.destinationIds.map((id) => ideasQuery(tripId, id)) });
  const ideas = ideaQueries.flatMap((q) => q.data ?? []);
  const unscheduled = ideas.filter((idea) => idea.visits.length === 0);
  const actions = useDayActions(ctx, plan);
  const [selection, setSelection] = useState<{ date: string; id: string; hop?: boolean } | null>(null);
  const selectedId = selection?.date === date ? selection.id : null;
  const select = (id: string | null, hop = false) => setSelection(id ? { date, id, hop } : null);
  const [dragging, setDragging] = useState(false);
  const [dropping, setDropping] = useState(false);

  const goDay = (to: string) =>
    void navigate({ to: "/trips/$tripId/days/$date", params: { tripId, date: to } });
  const nextUp = plan && date === ctx.today ? pickNextUp(plan.items, nowMinutes()) : null;
  const dayLabel = ctx.dayName(date).split(" · ")[0]!;

  const selectedItem = plan?.items.find((i) => i.key === selectedId);
  const selectedIdea = selectedId?.startsWith("idea:")
    ? unscheduled.find((i) => `idea:${i.id}` === selectedId)
    : undefined;
  const detail =
    plan && selectedItem && isEntry(selectedItem) && selectedItem.entry.idea ? (
      <VisitDetail
        key={selectedItem.key}
        item={selectedItem}
        plan={plan}
        ctx={ctx}
        actions={actions}
        focusHop={selection?.hop}
        onClose={() => select(null)}
      />
    ) : selectedIdea ? (
      <IdeaDetail
        idea={selectedIdea}
        ctx={ctx}
        onAdd={() => {
          actions.add(selectedIdea);
          select(null);
        }}
        onClose={() => select(null)}
      />
    ) : undefined;

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(IDEA_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDropping(true);
  };
  const onDrop = (event: DragEvent) => {
    setDropping(false);
    const id = event.dataTransfer.getData(IDEA_TYPE);
    const idea = unscheduled.find((i) => i.id === id);
    if (!idea) return;
    event.preventDefault();
    actions.add(idea);
  };

  const pastEnd = plan?.warnings.find((w) => w.kind === "pastDayEnd");
  const list = !plan ? (
    query.isError ? (
      <EmptyState icon="event_busy" title="This day is not part of the Trip" />
    ) : (
      <p className={styles.loading}>Loading the day…</p>
    )
  ) : (
    <div
      className={styles.pane}
      data-dropping={dropping || undefined}
      onDragOver={onDragOver}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <div className={styles.planHead}>
        <LabelTab>{date === ctx.today ? "Today" : "Day plan"}</LabelTab>
        <h1 className={styles.paneTitle}>
          {dayLabel} · {longDate(date)}
        </h1>
        <DayTotals plan={plan} />
      </div>
      {pastEnd && (
        <Banner tone="conflict">
          The day runs {formatDuration(pastEnd.minutes)} past its end time {plan.settings.endTime}.
        </Banner>
      )}
      <DayPlanList
        plan={plan}
        ctx={ctx}
        actions={actions}
        nextUpKey={nextUp?.key}
        selectedId={selectedId}
        onSelect={(key) => select(key === selectedId ? null : key)}
        onChangeHop={(key) => select(key, true)}
        onDragChange={setDragging}
        onDropOnDay={(item, point) => {
          const to = dropDateAt(point);
          if (!to || to === date) return false;
          actions.moveTo(item, to);
          return true;
        }}
        label={`Day Plan, ${ctx.dayName(date)}`}
      />
      <DaySettings plan={plan} ctx={ctx} />
      <IdeaDrawer
        ideas={unscheduled}
        ctx={ctx}
        selectedId={selectedId}
        onSelect={(id) => select(id === selectedId ? null : id)}
        onAdd={actions.add}
      />
      {actions.overlays}
    </div>
  );

  return (
    <TripFrame
      tripId={tripId}
      view="days"
      crumbs={[...(ctx.destination ? [{ label: ctx.destination.name }] : []), { label: dayLabel }]}
      subBar={<DayStrip ctx={ctx} onPick={goDay} dragging={dragging} />}
      list={list}
      listLabel="Day plan"
      map={
        plan && (
          <DayMap
            plan={plan}
            ctx={ctx}
            nextUpKey={nextUp?.key}
            ideas={unscheduled}
            selectedId={selectedId}
            onSelect={(id) => !id.startsWith("stay:") && select(id)}
          />
        )
      }
      detail={detail}
    />
  );
}
