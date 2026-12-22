import type { ButtonHTMLAttributes, ReactNode } from "react";
import { lineColourForStop } from "../design/tokens.ts";
import { Icon } from "./Icon.tsx";
import styles from "./Chip.module.css";

/** Booking Status of a Leg or Stay (only Legs can need no booking), plus Conflict. */
export type BookingStatus = "idea" | "planned" | "booked" | "noBooking" | "cancelled" | "conflict";

const statusText: Record<BookingStatus, string> = {
  idea: "Idea",
  planned: "Planned",
  booked: "Booked",
  noBooking: "No booking needed",
  cancelled: "Cancelled",
  conflict: "Conflict",
};

/** 28 px (`m`) beside headings and in detail panes; 22 px (`s`) inside rows, lists and tables. */
export type ChipSize = "m" | "s";

/**
 * Booking Status always pairs a word with a shape: Idea dashed, Planned outline,
 * Booked fill and tick, No booking needed outline and tick, Cancelled struck through, Conflict fill and warning sign.
 */
export function StatusChip({
  status,
  size = "m",
  children,
}: {
  status: BookingStatus;
  size?: ChipSize;
  children?: ReactNode;
}) {
  const icon =
    status === "booked" || status === "noBooking" ? "check" : status === "conflict" ? "warning" : undefined;
  return (
    <span className={`${styles.chip} ${styles[size]} ${styles[status]}`}>
      {icon && <Icon name={icon} filled={status === "conflict"} size={size === "m" ? 16 : 14} />}
      <span>{children ?? statusText[status]}</span>
    </span>
  );
}

export type Priority = "must" | "want" | "maybe";
const priorityText: Record<Priority, string> = { must: "Must do", want: "Want", maybe: "Maybe" };

/** Must do is filled ink, Want has an ink outline, Maybe a dashed muted outline. */
export function PriorityChip({ priority, size = "m" }: { priority: Priority; size?: ChipSize }) {
  return (
    <span className={`${styles.chip} ${styles[size]} ${styles[priority]}`}>{priorityText[priority]}</span>
  );
}

export type FilterChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  pressed: boolean;
  count?: number;
  icon?: string;
};

/** A toggle for filtering a list, with an optional count. */
export function FilterChip({
  label,
  pressed,
  count,
  icon,
  className,
  type = "button",
  ...rest
}: FilterChipProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-pressed={pressed}
      className={className ? `${styles.filter} ${className}` : styles.filter}
    >
      {pressed ? <Icon name="check" size={18} /> : icon && <Icon name={icon} filled size={18} />}
      <span>{label}</span>
      {count !== undefined && <span className={styles.count}>{count}</span>}
    </button>
  );
}

/**
 * The black caps tab for section labels. `now` is the sign-yellow variant, and is only
 * for Now and Next up.
 */
export function LabelTab({
  children,
  variant = "ink",
  as: Tag = "span",
  className,
}: {
  children: ReactNode;
  variant?: "ink" | "now";
  as?: "span" | "h2" | "h3" | "p";
  className?: string;
}) {
  const classes = `${styles.tab} ${variant === "now" ? styles.now : ""} ${className ?? ""}`;
  return <Tag className={classes}>{children}</Tag>;
}

/**
 * A Stop's two-digit code on its line colour, so similar colours are still told apart by number.
 * `label` gives screen readers the Stop's name.
 */
export function StopCode({ stop, size = "s", label }: { stop: number; size?: ChipSize; label?: string }) {
  const colour = lineColourForStop(stop).hex;
  const code = String(stop).padStart(2, "0");
  return (
    <span
      className={`${styles.code} ${size === "m" ? styles.codeM : ""}`}
      style={{ background: colour }}
      {...(label ? { role: "img", "aria-label": `Stop ${code}: ${label}` } : {})}
    >
      {code}
    </span>
  );
}
