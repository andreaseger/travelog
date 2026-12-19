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
    <fieldset className={styles.dates}>
      <legend className={styles.datesLabel}>Check-in and Check-out</legend>
      <div className={styles.datesLine}>
        <span className={styles.datesValue}>{summary}</span>
        <Button variant="quiet" icon="edit_calendar" onClick={onChange}>
          Change
        </Button>
      </div>
      {children}
    </fieldset>
  );
}
