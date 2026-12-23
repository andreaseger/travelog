import { IconButton } from "../components/Button.tsx";
import { pagerDays } from "./dayPager.ts";
import styles from "./DayPager.module.css";

export type DayPagerProps = {
  /** Every date of the Trip, `YYYY-MM-DD`, in order. */
  days: readonly string[];
  today: string;
  selected: string;
  onSelect: (date: string) => void;
  /** Opens the list of all days. */
  onAllDays?: () => void;
  /** How many days to offer; 3 on a phone, 4 on a roomier cover screen. */
  count?: number;
};

/** Under the phone's top bar: Today, Tomorrow, the next weekday, and all days. */
export function DayPager({ days, today, selected, onSelect, onAllDays, count = 3 }: DayPagerProps) {
  const list = pagerDays({ days, today, selected, count });
  return (
    <nav aria-label="Days" className={styles.pager}>
      {list.map((day) => (
        <button
          key={day.date}
          type="button"
          className={styles.day}
          data-date={day.date}
          aria-pressed={day.date === selected}
          aria-label={
            day.label === "Today" || day.label === "Tomorrow" ? `${day.label}, ${day.name}` : day.name
          }
          onClick={() => onSelect(day.date)}
        >
          <span className={styles.label}>{day.label}</span> {day.dayOfMonth}
        </button>
      ))}
      {onAllDays && (
        <IconButton
          icon="calendar_month"
          label="All days"
          size={24}
          tooltip={false}
          className={styles.allDays}
          onClick={onAllDays}
        />
      )}
    </nav>
  );
}
