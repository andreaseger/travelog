import { isClosedOn, type PlaceHours } from "@travelog/domain/rules";
import { Button, SectionTitle, Select, Sheet, StopNumber } from "../../components/index.ts";
import { stopOn } from "../TripFrame.tsx";
import type { DayContext, TripDay } from "./context.ts";
import { DayChoice } from "./DayChoice.tsx";
import { useDayWords } from "./dayWords.ts";
import { weekdayOf } from "./plan.ts";
import styles from "./day.module.css";

/** A run of days of the Trip to choose from. */
export function DayGrid({
  days,
  ctx,
  current,
  hours,
  onPick,
}: {
  days: readonly TripDay[];
  ctx: DayContext;
  /** The day the Visit is on now; it can't be picked. */
  current?: string;
  /** Of the place of the Visit. */
  hours?: PlaceHours | null;
  onPick: (date: string) => void;
}) {
  return (
    <DayChoice
      hours={hours}
      days={days}
      today={ctx.today}
      nameOf={(day) => ctx.dayName(day.date)}
      current={current}
      onPick={onPick}
    />
  );
}

/** Every other day of the Trip in one row to swipe through, from the one after `current` (or `from`) on. */
export function DayStrip({
  ctx,
  current,
  marked,
  from,
  days = ctx.overview.days,
  hours,
  onPick,
}: {
  ctx: DayContext;
  /** The day it is on, left out. */
  current?: string;
  /** The day it is on, shown as such. */
  marked?: string;
  from?: string;
  days?: readonly TripDay[];
  /** Of the place that goes on a day. */
  hours?: PlaceHours | null;
  onPick: (date: string) => void;
}) {
  const wordOf = useDayWords(ctx);
  const others = days.filter((d) => d.date !== current);
  const start = from ?? others.find((d) => !current || d.date > current)?.date ?? others.at(-1)?.date;
  return (
    <DayChoice
      days={others}
      today={ctx.today}
      nameOf={(day) => ctx.dayName(day.date)}
      wordOf={wordOf}
      hours={hours}
      current={marked}
      strip={start ? { from: start } : undefined}
      onPick={onPick}
    />
  );
}

/**
 * Move a Visit to another day: the days of this Stop, any other day of the Trip, or back to the
 * Ideas without a day. A side drawer on bigger screens, a bottom sheet on the phone.
 */
export function MoveSheet({
  ctx,
  name,
  hours,
  open,
  onClose,
  onMove,
  onUnschedule,
}: {
  ctx: DayContext;
  name: string;
  /** Of its place. */
  hours?: PlaceHours | null;
  open: boolean;
  onClose: () => void;
  onMove: (date: string) => void;
  onUnschedule: () => void;
}) {
  const place = ctx.destination?.name ?? "Home";
  return (
    <Sheet title={`Move ${name} to…`} open={open} onClose={onClose}>
      <div className={styles.sheetBody}>
        <SectionTitle as="h3">Days in {place}</SectionTitle>
        <DayGrid days={ctx.stopDays} ctx={ctx} current={ctx.date} hours={hours} onPick={onMove} />
        <Select
          label="Another day"
          value=""
          onChange={(event) => event.target.value && onMove(event.target.value)}
        >
          <option value="">Pick a day…</option>
          {ctx.overview.days
            .filter((d) => d.date !== ctx.date)
            .map((d) => (
              <option key={d.date} value={d.date}>
                {ctx.dayName(d.date)}
                {d.title && ` · ${d.title}`}
                {isClosedOn(hours, d.date) && " · closed"}
              </option>
            ))}
        </Select>
        <Button fullWidth onClick={onUnschedule}>
          Back to the Ideas without a day
        </Button>
      </div>
    </Sheet>
  );
}

/** Days one below the other, for a Stop where some have a title to read; the others say what they hold. */
function DayRows({
  days,
  ctx,
  onPick,
}: {
  days: readonly TripDay[];
  ctx: DayContext;
  onPick: (date: string) => void;
}) {
  const wordOf = useDayWords(ctx);
  return (
    <ul className={styles.dayRows}>
      {days.map((day) => (
        <li key={day.date}>
          <button
            type="button"
            className={styles.dayRow}
            data-when={day.date < ctx.today ? "past" : day.date === ctx.today ? "today" : undefined}
            aria-label={[
              ctx.dayName(day.date),
              day.title ?? wordOf(day),
              day.isTravelDay && "Travel Day",
              day.date === ctx.today && "today",
            ]
              .filter(Boolean)
              .join(", ")}
            onClick={() => onPick(day.date)}
          >
            <span className={styles.dayRowDate}>
              {weekdayOf(day.date)} {+day.date.slice(8, 10)}
            </span>
            {day.title ? <span>{day.title}</span> : <span className={styles.dayRowWord}>{wordOf(day)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Every day of the Trip by Stop, for the phone's "All days". */
export function AllDaysSheet({
  ctx,
  open,
  onClose,
  onPick,
}: {
  ctx: DayContext;
  open: boolean;
  onClose: () => void;
  onPick: (date: string) => void;
}) {
  const { overview } = ctx;
  // Each day goes with the Stop it belongs to (the arriving one on a Travel Day), or with Home.
  const groups: { key: string; stop?: number; name: string; days: TripDay[] }[] = [];
  for (const day of overview.days) {
    const stop = stopOn(overview, day.date);
    const key = stop?.id ?? `home-${groups.length}`;
    const last = groups.at(-1);
    if (last && (last.key === key || (!stop && last.stop === undefined))) {
      last.days.push(day);
      continue;
    }
    const name = stop
      ? (overview.destinations.find((d) => d.id === stop.destinationId)?.name ?? "")
      : overview.trip.homeName;
    groups.push({ key, stop: stop?.number, name, days: [day] });
  }
  return (
    <Sheet title="All days" open={open} onClose={onClose}>
      <div className={styles.sheetBody}>
        {groups.map((group) => (
          <section key={group.key} className={styles.daySection}>
            <SectionTitle as="h3">
              {group.stop !== undefined && <StopNumber stop={group.stop} label={group.name} />} {group.name}
            </SectionTitle>
            {group.days.some((d) => d.title) ? (
              <DayRows days={group.days} ctx={ctx} onPick={onPick} />
            ) : (
              <DayGrid days={group.days} ctx={ctx} onPick={onPick} />
            )}
          </section>
        ))}
      </div>
    </Sheet>
  );
}
