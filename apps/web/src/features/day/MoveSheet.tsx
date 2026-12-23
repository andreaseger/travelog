import { Button, Icon, Select, Sheet, StopNumber } from "../../components/index.ts";
import { stopOn } from "../TripFrame.tsx";
import type { DayContext, TripDay } from "./context.ts";
import { weekdayOf } from "./plan.ts";
import styles from "./day.module.css";

/** Buttons for a run of days: weekday, day of the month and Day number; Travel Days and today marked. */
export function DayGrid({
  days,
  ctx,
  current,
  onPick,
}: {
  days: readonly TripDay[];
  ctx: DayContext;
  /** The day the Visit is on now; it can't be picked. */
  current?: string;
  onPick: (date: string) => void;
}) {
  return (
    <div className={styles.dayGrid}>
      {days.map((d) => (
        <button
          key={d.date}
          type="button"
          className={styles.dayCell}
          aria-current={d.date === current ? "date" : undefined}
          disabled={d.date === current}
          aria-label={`${ctx.dayName(d.date)}${d.isTravelDay ? ", Travel Day" : ""}${d.date === ctx.today ? ", today" : ""}`}
          onClick={() => onPick(d.date)}
        >
          <span className={styles.dayCellWeek}>
            {d.date === ctx.today ? "Today" : weekdayOf(d.date)} {+d.date.slice(8, 10)}
          </span>
          <span className={styles.dayCellNumber}>
            Day {d.dayNumber}
            {d.isTravelDay && <Icon name="train" size={16} label="Travel Day" />}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Move a Visit to another day: the days of this Stop, any other day of the Trip, or back to the
 * Ideas without a day. A side drawer on bigger screens, a bottom sheet on the phone.
 */
export function MoveSheet({
  ctx,
  name,
  open,
  onClose,
  onMove,
  onUnschedule,
}: {
  ctx: DayContext;
  name: string;
  open: boolean;
  onClose: () => void;
  onMove: (date: string) => void;
  onUnschedule: () => void;
}) {
  const place = ctx.destination?.name ?? "Home";
  return (
    <Sheet title={`Move ${name} to…`} open={open} onClose={onClose}>
      <div className={styles.sheetBody}>
        <h3 className={styles.sectionTitle}>Days in {place}</h3>
        <DayGrid days={ctx.stopDays} ctx={ctx} current={ctx.date} onPick={onMove} />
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
              </option>
            ))}
        </Select>
        <Button icon="lightbulb" fullWidth onClick={onUnschedule}>
          Back to the Ideas without a day
        </Button>
      </div>
    </Sheet>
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
            <h3 className={styles.sectionTitle}>
              {group.stop !== undefined && <StopNumber stop={group.stop} label={group.name} />} {group.name}
            </h3>
            <DayGrid days={group.days} ctx={ctx} onPick={onPick} />
          </section>
        ))}
      </div>
    </Sheet>
  );
}
