import { Icon, Menu, useToast, type MenuItem } from "../../components/index.ts";
import { useAddVisit, useRemoveVisit, type Idea, type Visit } from "../../data/board.ts";
import { shortDate, type BoardDay } from "./logic.ts";
import styles from "./Board.module.css";

/** "Day 21 · Tue 21 Apr"; a Visit outside the Trip's dates has no day number. */
export const dayName = (day: { dayNumber: number | null; date: string }) =>
  day.dayNumber === null ? shortDate(day.date) : `Day ${day.dayNumber} · ${shortDate(day.date)}`;

/** Adding and removing Visits from the board, each with a toast that offers Undo. */
export function useVisitActions(tripId: string, destinationId: string) {
  const toast = useToast();
  const addVisit = useAddVisit(tripId, destinationId);
  const removeVisit = useRemoveVisit(tripId, destinationId);
  const failed = () =>
    toast.show({ message: "That didn't save. Check the connection and try again.", icon: "error" });

  const add = (idea: Idea, day: BoardDay) => {
    const entryId = crypto.randomUUID();
    addVisit.mutate({ idea, date: day.date, dayNumber: day.dayNumber, entryId }, { onError: failed });
    toast.undoable(`${idea.name} added to Day ${day.dayNumber}`, () =>
      removeVisit.mutate({ entryId }, { onError: failed }),
    );
  };
  const remove = (idea: Idea, visit: Visit) => {
    removeVisit.mutate({ entryId: visit.entryId }, { onError: failed });
    toast.undoable(`${idea.name} removed from ${dayName(visit)}; it stays on the board`, () =>
      addVisit.mutate(
        { idea, date: visit.date, dayNumber: visit.dayNumber, entryId: crypto.randomUUID() },
        { onError: failed },
      ),
    );
  };
  return { add, remove };
}

/**
 * Every day of the Stop as a square button: pressed where the Idea already has a Visit (pressing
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
  onAdd: (day: BoardDay) => void;
  onRemove: (visit: Visit) => void;
}) {
  if (!days.length)
    return <p className={`${styles.muted} ${styles.small}`}>This Destination has no days yet.</p>;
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
                onClick={() => (visit ? onRemove(visit) : onAdd(day))}
              >
                <span className={styles.dayNumber}>D{day.dayNumber}</span>
                <span className={styles.dayDate}>{shortDate(day.date).slice(0, -4)}</span>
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

/** The row action: a menu of the Stop's days. */
export function AddToDayMenu({
  idea,
  days,
  onAdd,
}: {
  idea: Idea;
  days: readonly BoardDay[];
  onAdd: (day: BoardDay) => void;
}) {
  const items: MenuItem[] = days.map((day) => ({
    id: day.date,
    label: `${dayName(day)}${day.isTravelDay ? " · Travel Day" : ""}`,
    icon: day.isTravelDay ? "luggage" : "event",
    onSelect: () => onAdd(day),
  }));
  if (!items.length) return null;
  return <Menu label={`Add ${idea.name} to a day`} icon="calendar_add_on" items={items} />;
}
