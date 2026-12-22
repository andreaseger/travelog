import { Button, Icon, Menu, type MenuItem } from "../../components/index.ts";
import type { Idea, Visit } from "../../data/board.ts";
import { shortDate, type BoardDay } from "./logic.ts";
import styles from "./Board.module.css";

/** "Day 21 · Tue 21 Apr"; a Visit outside the Trip's dates has no day number. */
export const dayName = (day: { dayNumber: number | null; date: string }) =>
  day.dayNumber === null ? shortDate(day.date) : `Day ${day.dayNumber} · ${shortDate(day.date)}`;

/** "Fri 10", for a button. */
export const dayOfMonth = (date: string) => shortDate(date).replace(/ \w+$/, "");

/**
 * Every day it can go on as a square button: pressed where the Idea already has a Visit (pressing
 * it again removes that Visit), Travel Days dashed.
 */
export function AddToDayGrid({
  idea,
  days,
  onAdd,
  onRemove,
}: {
  idea: Idea;
  days: readonly BoardDay[];
  onAdd: (date: string) => void;
  onRemove: (visit: Visit) => void;
}) {
  if (!days.length)
    return (
      <p className={`${styles.muted} ${styles.small}`}>
        No Stop is near it yet, so there are no days to put it on.
      </p>
    );
  return (
    <>
      <ul className={styles.days} aria-label={`Add ${idea.name} to a day`}>
        {days.map((day) => {
          const visit = idea.visits.find((v) => v.date === day.date);
          const label = `${dayName(day)}${day.isTravelDay ? ", Travel Day" : ""}`;
          return (
            <li key={day.date}>
              <button
                type="button"
                className={`${styles.day} ${day.isTravelDay ? styles.travel : ""}`}
                aria-pressed={!!visit}
                aria-label={label}
                title={visit ? `${label}: added. Press to remove` : label}
                onClick={() => (visit ? onRemove(visit) : onAdd(day.date))}
              >
                <span className={styles.dayNumber}>D{day.dayNumber}</span>
                <span className={styles.dayDate}>{dayOfMonth(day.date)}</span>
                {visit ? (
                  <Icon name="check" size={16} className={styles.dayMark} />
                ) : (
                  day.isTravelDay && <Icon name="luggage" size={16} className={styles.dayMark} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <p className={styles.legend}>
        <span>
          <Icon name="luggage" size={16} /> Travel Day
        </span>
        <span>
          <Icon name="check" size={16} /> Added
        </span>
      </p>
    </>
  );
}

/** The row action: puts the Idea on the day shown in one click, else offers every day in a menu. */
export function AddToDayButton({
  idea,
  day,
  days,
  onAdd,
}: {
  idea: Pick<Idea, "name">;
  /** The day shown, or undefined to choose one. */
  day: string | undefined;
  days: readonly BoardDay[];
  onAdd: (date: string) => void;
}) {
  if (day)
    return (
      <Button icon="add" aria-label={`Add ${idea.name} to ${shortDate(day)}`} onClick={() => onAdd(day)}>
        {dayOfMonth(day)}
      </Button>
    );
  if (!days.length) return null;
  const items: MenuItem[] = days.map((d) => ({
    id: d.date,
    label: `${dayName(d)}${d.isTravelDay ? " · Travel Day" : ""}`,
    icon: d.isTravelDay ? "luggage" : "event",
    onSelect: () => onAdd(d.date),
  }));
  return <Menu label={`Add ${idea.name} to a day`} icon="add" text="Day" items={items} />;
}
