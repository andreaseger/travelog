import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Button, EmptyState, Icon, MarkShape, separated, Sheet } from "../../components/index.ts";
import type { DayPlan } from "../../data/day.ts";
import type { DayContext } from "../day/context.ts";
import { DayPlanList, DayTotals } from "../day/DayPlanList.tsx";
import { dropDateAt } from "../day/dropDate.ts";
import { LegNotes, legWithNotes, UntimedLegNotes } from "../day/LegNotes.tsx";
import { NextUpVisit, TicketCard } from "../day/NextUpCard.tsx";
import { OutingsLine } from "../day/OutingsLine.tsx";
import {
  formatDuration,
  isEntry,
  nextSegment,
  nowMinutes,
  tonight,
  type SegmentItem,
  type VisitItem,
} from "../day/plan.ts";
import type { DayActions } from "../day/useDayActions.tsx";
import type { Gap } from "./gaps.ts";
import day from "../day/day.module.css";
import styles from "./Days.module.css";

/**
 * The day's plan in the sheet: on today what is next up first, then the rest, with what is behind
 * you folded away; on any other day all of it, with the room it has between its Visits.
 */
export function PlanList({
  plan,
  ctx,
  title,
  cover,
  actions,
  next,
  large,
  numbers,
  gaps,
  onSelect,
  onSelectStay,
  onLookAround,
  onNearby,
}: {
  plan: DayPlan;
  ctx: DayContext;
  /** What the day is about, or the field for it. */
  title: ReactNode;
  /** The day's picture. */
  cover: ReactNode;
  actions: DayActions;
  next: VisitItem | SegmentItem | null;
  /** The sheet is all the way up: Next up is as large as it goes. */
  large: boolean;
  /** Each Visit's number on the map, by key. */
  numbers: ReadonlyMap<string, number | undefined>;
  /** Free time by the Visit before it; left out where there is nothing to plan. */
  gaps?: ReadonlyMap<string, Gap>;
  onSelect: (ideaId: string) => void;
  onSelectStay: (stayId: string) => void;
  /** Shows what is near an Idea. */
  onLookAround: (ideaId: string) => void;
  onNearby: () => void;
}) {
  const { tripId, date, overview } = ctx;
  const navigate = useNavigate();
  /** The key of the Segment whose ticket is open. */
  const [ticketKey, setTicketKey] = useState<string | null>(null);
  const opened = plan.items.find((i) => i.key === ticketKey);
  const isToday = date === ctx.today;
  const now = isToday ? nowMinutes(ctx.timeZone) : undefined;
  const nextIndex = next ? plan.items.indexOf(next) : -1;
  // Tickets matter on the day itself.
  const ticket =
    isToday && next?.kind !== "segment" ? nextSegment(plan.items.slice(Math.max(0, nextIndex)), now) : null;
  const nextLeg = next?.kind === "segment" && legWithNotes(overview, next.segment.id);
  const keys = plan.items.map((i) => i.key);
  const earlier = next ? keys.slice(0, nextIndex) : [];
  const dayLabel = ctx.dayName(date);
  const pastEnd = plan.warnings.find((w) => w.kind === "pastDayEnd");
  // Leaving the Stay and coming back alone is no plan.
  const isEmpty = !plan.items.some((i) => i.kind !== "stay");
  const stay = tonight(plan);
  const sleeping = overview.stops.some((s) => s.arriveDate <= date && date < s.departDate);

  const list = (label: string, shown?: string[]) => (
    <DayPlanList
      plan={plan}
      ctx={ctx}
      actions={actions}
      keys={shown}
      phone
      nextUpKey={next?.key}
      numbers={numbers}
      onSelect={(key) => {
        const ideaId = plan.items.filter(isEntry).find((i) => i.key === key)?.entry.ideaId;
        if (ideaId) onSelect(ideaId);
      }}
      onDropOnDay={(item, at) => {
        const to = dropDateAt(at);
        if (!to || to === date) return false;
        actions.moveTo(item, to);
        return true;
      }}
      onSelectStay={onSelectStay}
      onSelectSegment={(item) => setTicketKey(item.key)}
      below={(item) => {
        const gap = gaps?.get(item.key);
        const ideaId = isEntry(item) && item.entry.ideaId;
        return (
          gap &&
          ideaId && (
            <button type="button" className={styles.gap} onClick={() => onLookAround(ideaId)}>
              <Icon name="add" size={20} />
              {gap.minutes === null ? `Free from ${gap.from}` : `${formatDuration(gap.minutes)} free`} · see
              what's near
            </button>
          )
        );
      }}
      label={label}
    />
  );
  const about = (
    <div className={styles.dayAbout}>
      <p className={styles.muted}>
        {separated([
          ctx.day && `Day\u00a0${ctx.day.dayNumber}`,
          ctx.day?.isTravelDay && "Travel\u00a0Day",
          stay ? `Tonight: ${stay.name}` : sleeping && date >= ctx.today && "No Stay yet",
        ])}
      </p>
      <OutingsLine tripId={tripId} overview={overview} date={date} />
    </div>
  );
  return (
    <section aria-label="Plan" className={styles.plan}>
      {!isToday && cover}
      {title}
      {pastEnd && (
        <p role="alert" className={styles.warning}>
          <MarkShape status="conflict" size={11} />
          Runs {formatDuration(pastEnd.minutes)} past its end at {plan.settings.endTime}
        </p>
      )}
      {!isToday && about}
      <UntimedLegNotes overview={overview} date={date} />
      {next?.kind === "segment" ? (
        <TicketCard tripId={tripId} item={next} nextUp compact={!large} />
      ) : (
        next && (
          <NextUpVisit
            item={next}
            items={plan.items}
            ctx={ctx}
            actions={actions}
            compact={!large}
            onOpen={() => next.entry.ideaId && onSelect(next.entry.ideaId)}
          />
        )
      )}
      {nextLeg && <LegNotes overview={overview} leg={nextLeg} />}
      {ticket && <TicketCard tripId={tripId} item={ticket} nextUp={false} />}
      {isToday && !next && plan.items.some((i) => i.kind === "visit") && (
        <p className={styles.muted}>Everything planned for today is done.</p>
      )}
      {isEmpty && (
        <EmptyState
          title={isToday ? "Nothing planned today" : "Nothing planned on this day"}
          actions={
            ctx.stop ? (
              <Button onClick={onNearby}>See what's near</Button>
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
      {plan.items.length > 0 &&
        (next ? (
          <section aria-label="Later today">
            {list(`Later today, ${dayLabel}`, keys.slice(nextIndex + 1))}
          </section>
        ) : (
          list(`Day Plan, ${dayLabel}`)
        ))}
      {earlier.length > 0 && (
        <details className={day.earlier}>
          <summary>
            Earlier today <span className={day.count}>{earlier.length}</span>
            <Icon name="chevron_right" size={20} />
          </summary>
          {list(`Earlier today, ${dayLabel}`, earlier)}
        </details>
      )}
      {isToday && about}
      {/* On the day itself what comes next goes first. */}
      {isToday && cover}
      <DayTotals plan={plan} />
      {(opened?.kind === "segment" || opened?.kind === "arrival") && (
        <Sheet fit open title="Ticket" onClose={() => setTicketKey(null)}>
          <TicketCard tripId={tripId} item={opened} nextUp={false} alone />
        </Sheet>
      )}
    </section>
  );
}
