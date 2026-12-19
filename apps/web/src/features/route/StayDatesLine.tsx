import type { ReactNode } from "react";
import { Button } from "../../components/Button.tsx";
import styles from "./Stay.module.css";

/**
 * A Stay's dates folded into one line, "Fri 3 Sep → Mon 6 Sep · 3 nights · Change", for the
 * usual case where they are the Stop's. `children` are the hidden inputs that submit them.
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
      <div className={styles.datesHead}>
        <span className={styles.datesLabel}>Check-in and Check-out</span>
        <Button
          variant="quiet"
          icon="edit_calendar"
          aria-label={`Change check-in and check-out: ${summary}`}
          onClick={onChange}
        >
          Change
        </Button>
      </div>
      <span className={styles.datesValue}>{summary}</span>
      {children}
    </div>
  );
}
