import type { ReactNode } from "react";
import { Icon } from "../components/index.ts";
import styles from "./TodoRow.module.css";

/** A To-do written by hand: a box to tick, what to do, and when. */
export function TodoRow({
  title,
  meta,
  done,
  overdue,
  onToggle,
  trailing,
}: {
  title: string;
  /** "Due Tue 21 Apr". */
  meta?: ReactNode;
  done?: boolean;
  /** Its day is over: `meta` in red. */
  overdue?: boolean;
  onToggle: () => void;
  trailing?: ReactNode;
}) {
  return (
    <li className={styles.row}>
      <button
        type="button"
        className={styles.tick}
        aria-pressed={done}
        aria-label={`${title} done`}
        onClick={onToggle}
      >
        <span>{done && <Icon name="check" size={18} />}</span>
      </button>
      <span className={styles.text}>
        <span className={done ? styles.done : undefined}>{title}</span>
        {meta && <span className={overdue ? styles.overdue : styles.meta}>{meta}</span>}
      </span>
      {trailing}
    </li>
  );
}
