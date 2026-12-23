import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ideaCategoryIcons } from "../design/tokens.ts";
import { Icon } from "./Icon.tsx";
import styles from "./Labels.module.css";

export type Priority = "must" | "want" | "maybe";
export const priorityText: Record<Priority, string> = { must: "Must", want: "Want", maybe: "Maybe" };

/** Must, Want or Maybe as plain text in a second line; Must in 600. */
export function PriorityText({ priority }: { priority: Priority }) {
  return (
    <span className={`${styles.priority} ${priority === "must" ? styles.must : ""}`}>
      {priorityText[priority]}
    </span>
  );
}

export type FilterChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  pressed: boolean;
  count?: number;
};

/** A toggle for filtering a list, as text with an optional count; on panel while it is on. */
export function FilterChip({ label, pressed, count, className, type = "button", ...rest }: FilterChipProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-pressed={pressed}
      className={className ? `${styles.filter} ${className}` : styles.filter}
    >
      <span>{label}</span>
      {count !== undefined && <span className={styles.count}>{count}</span>}
    </button>
  );
}

/** The name of a section. `small` is for headings inside a pane, over a list or a part of the details. */
export function SectionTitle({
  children,
  count,
  small = true,
  as: Tag = "h2",
  className,
}: {
  children: ReactNode;
  /** Shown after it, muted. */
  count?: number;
  small?: boolean;
  as?: "h1" | "h2" | "h3" | "h4";
  className?: string;
}) {
  return (
    <Tag className={`${styles.section} ${small ? styles.small : ""} ${className ?? ""}`}>
      {children}
      {count !== undefined && <span className={styles.count}> {count}</span>}
    </Tag>
  );
}

/** The small muted line above a title that says what it is: "Leg · Sun 19 Apr". `now` is for Next up and Today. */
export function Kicker({ children, now }: { children: ReactNode; now?: boolean }) {
  return <p className={`${styles.kicker} ${now ? styles.now : ""}`}>{children}</p>;
}

/** A Stop's number as it stands before its name: plain and muted. */
export function StopNumber({ stop, label }: { stop: number; label?: string }) {
  return (
    <span
      className={styles.number}
      {...(label ? { role: "img", "aria-label": `Stop ${stop}: ${label}` } : {})}
    >
      {stop}
    </span>
  );
}

export type IdeaCategory = keyof typeof ideaCategoryIcons;

/** The category of an Idea or Visit as a bare icon, with its name where nothing else says it. */
export function CategoryIcon({
  category,
  size = 20,
  label,
}: {
  category: IdeaCategory;
  size?: number;
  label?: string;
}) {
  return <Icon name={ideaCategoryIcons[category]} size={size} className={styles.category} label={label} />;
}
