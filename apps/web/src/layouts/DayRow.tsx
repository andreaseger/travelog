import { useEffect, useRef } from "react";
import styles from "./DayRow.module.css";

const words = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

export type DayRowProps = {
  /** Every day of the Trip in order, its date as `YYYY-MM-DD`. The title is read out, there is no room to show it. */
  days: readonly { date: string; title?: string | null }[];
  today: string;
  selected: string;
  onSelect: (date: string) => void;
};

/** Under the phone's top bar: every day of the Trip in one row, the one shown in view. A Visit dropped on one moves there. */
export function DayRow({ days, today, selected, onSelect }: DayRowProps) {
  const row = useRef<HTMLElement>(null);
  const seen = useRef(false);
  useEffect(() => {
    const day = row.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!row.current || !day) return;
    // Scrolls only the row, never the page; the day before stays in sight.
    row.current.scrollTo({
      left: day.offsetLeft - row.current.offsetLeft - 72,
      behavior: seen.current ? "smooth" : "instant",
    });
    seen.current = true;
  }, [selected]);
  return (
    <nav ref={row} aria-label="Days" className={styles.row}>
      {days.map(({ date, title }, i) => {
        const isToday = date === today;
        const short = `${words(date, { weekday: "short" })} ${+date.slice(8, 10)}`;
        return (
          <button
            key={date}
            type="button"
            className={styles.day}
            data-drop-date={date}
            data-today={isToday || undefined}
            aria-pressed={date === selected}
            aria-label={`${isToday ? "Today, " : ""}Day ${i + 1} · ${short} ${words(date, { month: "short" })}${title ? ` · ${title}` : ""}`}
            onClick={() => onSelect(date)}
          >
            {isToday ? "Today" : short}
          </button>
        );
      })}
    </nav>
  );
}
