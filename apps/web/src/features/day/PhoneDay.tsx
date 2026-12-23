import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button, EmptyState, Icon, SectionTitle } from "../../components/index.ts";
import { useDayPlan, type DayPlan } from "../../data/day.ts";
import { DayPager } from "../../layouts/DayPager.tsx";
import { dayLink, stopLink } from "../stop/links.ts";
import { TripFrame } from "../TripFrame.tsx";
import { type DayContext } from "./context.ts";
import { OutingsLine } from "./OutingsLine.tsx";
import { LegNotes, legWithNotes, UntimedLegNotes } from "./LegNotes.tsx";
import { DayPlanList, DayTotals } from "./DayPlanList.tsx";
import { StaySheet } from "../route/StayPanel.tsx";
import { dropDateAt } from "./dropDate.ts";
import { AllDaysSheet } from "./MoveSheet.tsx";
import { NextUpVisit, TicketCard } from "./NextUpCard.tsx";
import { longDate, nextSegment, nowMinutes, pickNextUp, type SegmentItem } from "./plan.ts";
import { useDayActions } from "./useDayActions.tsx";
import styles from "./day.module.css";
import { DayMissing } from "./DayMissing.tsx";

/** Goes to a day on the phone: Today for today's date, else that day in its Stop. */
function usePhoneDayNavigation(ctx: DayContext) {
  const navigate = useNavigate();
  return (date: string) => {
    if (date === ctx.today) void navigate({ to: "/trips/$tripId/today", params: { tripId: ctx.tripId } });
    else void navigate(dayLink(ctx.tripId, ctx.overview, date));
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
 * Today on the phone, and a day outside every Stop the same way: the header, Next up (today only), the
 * next ticket on a Travel Day, and the rest of the day to tick off, reorder and move.
 */
export function PhoneDay({ ctx }: { ctx: DayContext }) {
  const { tripId, date } = ctx;
  const query = useDayPlan(tripId, date);
  const plan = query.data;
  const actions = useDayActions(ctx, plan);
  const navigate = useNavigate();
  const go = usePhoneDayNavigation(ctx);
  const pager = usePhonePager(ctx, go);
  const [stayId, setStayId] = useState<string | null>(null);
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
    content = <DayMissing ctx={ctx} query={query} />;
  } else {
    const now = isToday ? nowMinutes(ctx.timeZone) : undefined;
    const next = isToday ? pickNextUp(plan.items, now) : null;
    const nextIndex = next ? plan.items.indexOf(next) : -1;
    const ticket: SegmentItem | null =
      next?.kind === "segment" ? null : nextSegment(plan.items.slice(Math.max(0, nextIndex)), now);
    const nextLeg = next?.kind === "segment" && legWithNotes(ctx.overview, next.segment.id);
    const stay = tonight(plan);
    const keys = plan.items.map((i) => i.key);
    const later = isToday && next ? keys.slice(nextIndex + 1) : null;
    const earlier = isToday && next ? keys.slice(0, nextIndex) : null;
    // Leaving the Stay and coming back alone is no plan.
    const isEmpty = !plan.items.some((i) => i.kind !== "stay");
    const list = (listKeys: string[] | undefined, label: string) => (
      <DayPlanList
        plan={plan}
        ctx={ctx}
        actions={actions}
        keys={listKeys}
        phone
        nextUpKey={next?.key}
        onDropOnDay={onDropOnDay}
        onSelectStay={setStayId}
        label={label}
      />
    );
    content = (
      <div className={styles.today}>
        <header>
          <h1 className={styles.paneTitle}>{longDate(date)}</h1>
          {stay && <p className={styles.muted}>Tonight: {stay.name}</p>}
          <OutingsLine tripId={tripId} overview={ctx.overview} date={date} />
        </header>
        <UntimedLegNotes overview={ctx.overview} date={date} />
        {next?.kind === "visit" && <NextUpVisit item={next} items={plan.items} ctx={ctx} actions={actions} />}
        {next?.kind === "segment" && <TicketCard tripId={tripId} item={next} nextUp />}
        {nextLeg && <LegNotes overview={ctx.overview} leg={nextLeg} />}
        {ticket && <TicketCard tripId={tripId} item={ticket} nextUp={false} />}
        {isToday && !next && plan.items.some((i) => i.kind === "visit") && (
          <p className={styles.muted}>Everything planned for today is done.</p>
        )}
        {isEmpty && (
          <EmptyState
            title={isToday ? "Nothing planned today" : "Nothing planned on this day"}
            actions={
              ctx.stop ? (
                <Button
                  onClick={() => void navigate(stopLink(tripId, ctx.overview, ctx.stop!.id, date))}
                >{`Plan ${isToday ? "today" : "this day"}`}</Button>
              ) : (
                <Button onClick={() => void navigate({ to: "/trips/$tripId/route", params: { tripId } })}>
                  Open the Route
                </Button>
              )
            }
          >
            {ctx.stop
              ? `Add a place or pick one of the Ideas in ${ctx.destination?.name ?? "this Stop"}.`
              : "This day is outside every Stop."}
          </EmptyState>
        )}
        {isEmpty && plan.items.length === 0 ? null : later ? (
          <section className={styles.section} aria-label="Later today">
            {list(later, `Later today, ${dayLabel}`)}
          </section>
        ) : (
          <section className={styles.section} aria-label="Day plan">
            <SectionTitle as="h2">{isToday ? "Today" : "Day plan"}</SectionTitle>
            <DayTotals plan={plan} />
            {list(undefined, `Day Plan, ${ctx.dayName(date)}`)}
          </section>
        )}
        {earlier && earlier.length > 0 && (
          <details className={styles.earlier}>
            <summary>
              Earlier today <span className={styles.count}>{earlier.length}</span>
              <Icon name="chevron_right" size={20} />
            </summary>
            {list(earlier, `Earlier today, ${dayLabel}`)}
          </details>
        )}
        {actions.overlays}
        <StaySheet tripId={tripId} overview={ctx.overview} open={stayId} onClose={() => setStayId(null)} />
        {pager.sheet}
      </div>
    );
  }

  return (
    <TripFrame
      tripId={tripId}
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
