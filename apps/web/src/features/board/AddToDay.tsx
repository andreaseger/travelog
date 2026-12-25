import { isClosedOn } from "@travelog/domain/rules";
import { Button, Menu, type MenuItem } from "../../components/index.ts";
import type { Idea, Visit } from "../../data/board.ts";
import { DayChoice } from "../day/DayChoice.tsx";
import { shortDate, type BoardDay } from "./logic.ts";
import styles from "./Board.module.css";

/** "Day 21 · Tue 21 Apr"; a Visit outside the Trip's dates has no day number. */
export const dayName = (day: { dayNumber: number | null; date: string }) =>
  day.dayNumber === null ? shortDate(day.date) : `Day ${day.dayNumber} · ${shortDate(day.date)}`;

/** "Fri 10", for a button. */
export const dayOfMonth = (date: string) => shortDate(date).replace(/ \w+$/, "");

/**
 * Every day it can go on, side by side: pressed where the Idea already has a Visit (pressing it again
 * removes that Visit).
 */
export function AddToDayGrid({
  idea,
  days,
  today,
  onAdd,
  onRemove,
}: {
  idea: Idea;
  days: readonly BoardDay[];
  today: string;
  onAdd: (date: string) => void;
  onRemove: (visit: Visit) => void;
}) {
  if (!days.length)
    return <p className={styles.quiet}>No Stop is near it yet, so there are no days to put it on.</p>;
  const visitOn = (date: string) => idea.visits.find((v) => v.date === date);
  return (
    <DayChoice
      label={`Add ${idea.name} to a day`}
      days={days}
      today={today}
      nameOf={dayName}
      chosen={(date) => !!visitOn(date)}
      hours={idea.hours}
      onPick={(date) => {
        const visit = visitOn(date);
        if (visit) onRemove(visit);
        else onAdd(date);
      }}
    />
  );
}

/** The row action: puts the Idea on the day shown in one click, else offers every day in a menu. */
export function AddToDayButton({
  idea,
  day,
  days,
  onAdd,
}: {
  idea: Pick<Idea, "name" | "hours">;
  /** The day shown, or undefined to choose one. */
  day: string | undefined;
  days: readonly BoardDay[];
  onAdd: (date: string) => void;
}) {
  if (day)
    return (
      <Button
        variant="text"
        icon="add"
        aria-label={`Add ${idea.name} to ${shortDate(day)}`}
        onClick={() => onAdd(day)}
      >
        {dayOfMonth(day)}
      </Button>
    );
  if (!days.length) return null;
  const items: MenuItem[] = days.map((d) => ({
    id: d.date,
    label: `${dayName(d)}${d.title ? ` · ${d.title}` : ""}${d.isTravelDay ? " · Travel Day" : ""}${isClosedOn(idea.hours, d.date) ? " · closed" : ""}`,
    icon: d.isTravelDay ? "train" : "event",
    onSelect: () => onAdd(d.date),
  }));
  return <Menu label={`Add ${idea.name} to a day`} icon="add" text="Day" variant="text" items={items} />;
}
