import type { ReactNode } from "react";
import styles from "./Segmented.module.css";

export type SegmentedProps<T extends string> = {
  /** Names the group for screen readers: "Theme". */
  label: string;
  /** `icon` goes before the label, such as a way of travel or a status mark. */
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
};

/** Pick one of a few (2–4): the chosen one in ink. */
export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <fieldset aria-label={label} className={styles.group}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className={styles.option}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

export type TabsProps<T extends string> = {
  /** Names the group for screen readers: "Zoom level". */
  label: string;
  /** `count` stands after the label, muted; hidden at 0. */
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
};

/** What a pane shows, in words: Route, Ideas, To-dos, Notes. The current one is underlined. */
export function Tabs<T extends string>({ label, options, value, onChange }: TabsProps<T>) {
  return (
    <fieldset aria-label={label} className={styles.tabs}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className={styles.tab}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {!!option.count && <span className={styles.count}>{option.count}</span>}
        </button>
      ))}
    </fieldset>
  );
}
