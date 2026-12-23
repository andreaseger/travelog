import { Icon } from "../../components/index.ts";
import { weekdayOf } from "./plan.ts";
import styles from "./DayChoice.module.css";

/** A day to choose, with what it holds. */
export type ChoiceDay = { date: string; dayNumber: number; isTravelDay: boolean; visits: number };

/** More Visits than this look the same: a full day. */
const DOTS = 5;

/**
 * Days to choose from, side by side: the weekday, the day of the month, and below a dot for each Visit
 * and a train on a Travel Day. Behind you grey, today blue.
 */
export function DayChoice({
  label,
  days,
  today,
  nameOf,
  chosen,
  current,
  onPick,
}: {
  /** Names the list: "Add Senso-ji to a day". */
  label?: string;
  days: readonly ChoiceDay[];
  today: string;
  /** "Day 21 · Tue 21 Apr". */
  nameOf: (day: ChoiceDay) => string;
  /** Days it is on already, for days that switch on and off. */
  chosen?: (date: string) => boolean;
  /** The day it is on now; it can't be picked. */
  current?: string;
  onPick: (date: string) => void;
}) {
  return (
    <ul className={styles.days} aria-label={label}>
      {days.map((day) => {
        const on = chosen?.(day.date);
        const name = [nameOf(day), day.isTravelDay && "Travel Day", day.date === today && "today"]
          .filter(Boolean)
          .join(", ");
        return (
          <li key={day.date}>
            <button
              type="button"
              className={styles.day}
              aria-pressed={on}
              aria-current={day.date === current ? "date" : undefined}
              disabled={day.date === current}
              aria-label={name}
              data-tip={on ? `${name}: press to take it off` : name}
              data-when={day.date < today ? "past" : day.date === today ? "today" : undefined}
              onClick={() => onPick(day.date)}
            >
              <span className={styles.weekday}>{weekdayOf(day.date)}</span>
              <span className={styles.date}>{+day.date.slice(8, 10)}</span>
              <span className={styles.holds}>
                {on ? (
                  <Icon name="check" size={14} />
                ) : (
                  <>
                    {Array.from({ length: Math.min(DOTS, day.visits) }, (_, i) => (
                      <i key={i} />
                    ))}
                    {day.isTravelDay && <Icon name="train" size={12} />}
                  </>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
