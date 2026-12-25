import { isClosedOn, type PlaceHours } from "@travelog/domain/rules";
import { useLayoutEffect, useRef } from "react";
import { Icon } from "../../components/index.ts";
import { weekdayOf } from "./plan.ts";
import styles from "./DayChoice.module.css";

/** A day to choose, with what it holds. */
export type ChoiceDay = {
  date: string;
  dayNumber: number;
  isTravelDay: boolean;
  visits: number;
  title: string | null;
};

/** More Visits than this look the same: a full day. */
const DOTS = 5;

/**
 * Days to choose from, side by side: the weekday, the day of the month, and below a dot for each Visit
 * and a train on a Travel Day. Behind you grey, today blue.
 */
export function DayChoice<D extends ChoiceDay>({
  label,
  days,
  today,
  nameOf,
  chosen,
  current,
  onPick,
  strip,
  wordOf,
  hours,
}: {
  /** Names the list: "Add Senso-ji to a day". */
  label?: string;
  days: readonly D[];
  today: string;
  /** "Day 21 · Tue 21 Apr". */
  nameOf: (day: D) => string;
  /** Days it is on already, for days that switch on and off. */
  chosen?: (date: string) => boolean;
  /** The day it is on now; it can't be picked. */
  current?: string;
  onPick: (date: string) => void;
  /** One row that scrolls sideways, starting at this day or the first one after it. */
  strip?: { from: string };
  /** What a day holds in a word, in place of the dots. */
  wordOf?: (day: D) => string;
  /** Of the place that is put on a day: the days it is closed on say so. */
  hours?: PlaceHours | null;
}) {
  const list = useRef<HTMLUListElement>(null);
  const from = strip?.from;
  useLayoutEffect(() => {
    const row = list.current;
    if (!row || !from) return;
    const first = [...row.children].find((li) => (li as HTMLElement).dataset.date! >= from) as
      | HTMLElement
      | undefined;
    if (first)
      row.scrollLeft = first.offsetLeft - row.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft);
  }, [from]);
  return (
    <ul ref={list} className={strip ? styles.strip : styles.days} aria-label={label}>
      {days.map((day) => {
        const on = chosen?.(day.date);
        const closed = isClosedOn(hours, day.date);
        const name = [
          nameOf(day),
          day.title,
          !day.isTravelDay && wordOf?.(day),
          day.isTravelDay && "Travel Day",
          closed && "closed",
          day.date === today && "today",
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <li key={day.date} data-date={day.date}>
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
              <span className={(wordOf || closed) && !on ? styles.word : styles.holds}>
                {on ? (
                  <Icon name="check" size={14} />
                ) : closed ? (
                  "Closed"
                ) : wordOf ? (
                  wordOf(day)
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
