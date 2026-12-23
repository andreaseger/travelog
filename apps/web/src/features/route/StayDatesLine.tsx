import type { ReactNode } from "react";
import { Icon } from "../../components/index.ts";
import styles from "./Stay.module.css";

/**
 * A Stay's dates folded into one line, "Fri 3 Sep → Mon 6 Sep · 3 nights", for the usual case where
 * they are the Stop's; it opens the calendar. `children` are the hidden inputs that submit them.
 */
export function StayDatesLine({
  summary,
  onChange,
  children,
}: {
  summary: string;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.dates}>
      <span className={styles.datesLabel}>Dates</span>
      <button
        type="button"
        className={styles.datesBox}
        aria-label={`Change check-in and check-out: ${summary}`}
        onClick={onChange}
      >
        <span>{summary}</span>
        <Icon name="edit_calendar" size={20} />
      </button>
      {children}
    </div>
  );
}
