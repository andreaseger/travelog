import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { EmptyState, LabelTab } from "../../components/index.ts";
import { useDayPlan, type DayPlan } from "../../data/day.ts";
import { DayPager } from "../../layouts/DayPager.tsx";
import { TripFrame } from "../TripFrame.tsx";
import { type DayContext } from "./context.ts";
import { DayPlanList, DayTotals } from "./DayPlanList.tsx";
import { dropDateAt } from "./DayStrip.tsx";
import { AllDaysSheet } from "./MoveSheet.tsx";
import { NextUpVisit, TicketCard } from "./NextUpCard.tsx";
import { longDate, nextSegment, nowMinutes, pickNextUp, type SegmentItem } from "./plan.ts";
import { useDayActions } from "./useDayActions.tsx";
import styles from "./day.module.css";
import { separated } from "../../components/Separated.tsx";

/** Goes to a day on the phone: Today for today's date, else that day's page. */
export function usePhoneDayNavigation(ctx: DayContext) {
  const navigate = useNavigate();
  return (date: string) => {
    if (date === ctx.today) void navigate({ to: "/trips/$tripId/today", params: { tripId: ctx.tripId } });
    else void navigate({ to: "/trips/$tripId/days/$date", params: { tripId: ctx.tripId, date } });
  };
}

/** The Stay you sleep in after this day, if any. */
function tonight(plan: DayPlan) {
  for (const item of [...plan.items].reverse())
    if (item.kind === "checkIn" || item.key === "stay:end") return "stay" in item ? item.stay : null;
  return null;
}

/** The phone's day pager with All days, and swiping between days. */
export function usePhonePager(ctx: DayContext, go: (date: string) => void) {
  const [allDays, setAllDays] = useState(false);
  const index = ctx.dates.indexOf(ctx.date);
  return {
    pager: (
      <DayPager
        days={ctx.dates}
        today={ctx.today}
        selected={ctx.date}
        onSelect={go}
        onAllDays={() => setAllDays(true)}
      />
    ),
    onSwipe: (direction: "next" | "previous") => {
      const to = ctx.dates[index + (direction === "next" ? 1 : -1)];
      if (to) go(to);
    },
    sheet: (
      <AllDaysSheet
        ctx={ctx}
        open={allDays}
        onClose={() => setAllDays(false)}
        onPick={(date) => {
          setAllDays(false);
          go(date);
        }}
      />
    ),
  };
}

/**
 * Today on the phone, and any other day the same way: the header, Next up (today only), the
 * next ticket on a Travel Day, and the rest of the day to tick off, reorder and move.
 */
export function PhoneDay({ ctx }: { ctx: DayContext }) {
  const { tripId, date } = ctx;
  const query = useDayPlan(tripId, date);
  const plan = query.data;
  const actions = useDayActions(ctx, plan);
  const go = usePhoneDayNavigation(ctx);
  const pager = usePhonePager(ctx, go);
  const isToday = date === ctx.today;
  const dayLabel = ctx.dayName(date).split(" · ")[0]!;

  const onDropOnDay = (item: Parameters<typeof actions.moveTo>[0], point: { x: number; y: number }) => {
    const to = dropDateAt(point);
    if (!to || to === date) return false;
    actions.moveTo(item, to);
    return true;
  };

  let content;
  if (!plan) {
    content = query.isError ? (
      <EmptyState icon="event_busy" title="This day is not part of the Trip" />
    ) : (
      <p className={styles.loading}>Loading the day…</p>
    );
  } else {
    const now = isToday ? nowMinutes() : undefined;
    const next = isToday ? pickNextUp(plan.items, now) : null;
    const nextIndex = next ? plan.items.indexOf(next) : -1;
    const ticket: SegmentItem | null =
      next?.kind === "segment" ? null : nextSegment(plan.items.slice(Math.max(0, nextIndex)), now);
    const stay = tonight(plan);
    const keys = plan.items.map((i) => i.key);
    const later = isToday && next ? keys.slice(nextIndex + 1) : null;
    const earlier = isToday && next ? keys.slice(0, nextIndex) : null;
    const list = (listKeys: string[] | undefined, label: string) => (
      <DayPlanList
        plan={plan}
        ctx={ctx}
        actions={actions}
        keys={listKeys}
        phone
        nextUpKey={next?.key}
        onDropOnDay={onDropOnDay}
        label={label}
      />
    );
    content = (
      <div className={styles.today}>
        <header>
          <h1 className={styles.paneTitle}>{longDate(date)}</h1>
          <p className={styles.muted}>
            {separated([
              ctx.destination?.name ?? ctx.overview.trip.homeName,
              dayLabel,
              stay && `Tonight: ${stay.name}`,
            ])}
          </p>
        </header>
        {next?.kind === "visit" && <NextUpVisit item={next} items={plan.items} ctx={ctx} actions={actions} />}
        {next?.kind === "segment" && <TicketCard item={next} nextUp />}
        {ticket && <TicketCard item={ticket} nextUp={false} />}
        {isToday && !next && plan.items.some((i) => i.kind === "visit") && (
          <p className={styles.dayDone}>Everything planned for today is done.</p>
        )}
        {later ? (
          <section className={styles.section} aria-label="Later today">
            <LabelTab as="h2">Later today</LabelTab>
            {list(later, `Later today, ${dayLabel}`)}
          </section>
        ) : (
          <section className={styles.section} aria-label="Day plan">
            <LabelTab as="h2">{isToday ? "Today" : "Day plan"}</LabelTab>
            <DayTotals plan={plan} />
            {list(undefined, `Day Plan, ${ctx.dayName(date)}`)}
          </section>
        )}
        {earlier && earlier.length > 0 && (
          <details className={styles.earlier}>
            <summary>Earlier today ({earlier.length})</summary>
            {list(earlier, `Earlier today, ${dayLabel}`)}
          </details>
        )}
        {actions.overlays}
        {pager.sheet}
      </div>
    );
  }

  return (
    <TripFrame
      tripId={tripId}
      view="days"
      list={content}
      phone={{
        tab: "today",
        title: `${dayLabel} · ${ctx.destination?.name ?? ctx.overview.trip.homeName}`,
        pager: pager.pager,
        onSwipe: pager.onSwipe,
        content,
      }}
    />
  );
}
