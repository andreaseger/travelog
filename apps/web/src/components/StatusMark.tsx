import type { ReactNode } from "react";
import styles from "./StatusMark.module.css";

/** Booking Status of a Leg or Stay (only Legs can need no booking), plus Conflict. */
export type BookingStatus = "idea" | "planned" | "booked" | "noBooking" | "cancelled" | "conflict";

export const statusText: Record<BookingStatus, string> = {
  idea: "Idea",
  planned: "Planned",
  booked: "Booked",
  noBooking: "No booking needed",
  cancelled: "Cancelled",
  conflict: "Conflict",
};

const ring = { r: 4.75, cx: 6, cy: 6, fill: "none", stroke: "currentColor", strokeWidth: 1.5 } as const;

/** More ink means more certain: dotted, outlined, filled. A Conflict is a triangle. */
const shapes: Record<BookingStatus, ReactNode> = {
  idea: <circle {...ring} strokeDasharray="1.5 2.23" />,
  planned: <circle {...ring} />,
  booked: <circle cx={6} cy={6} r={5.5} fill="currentColor" />,
  noBooking: (
    <>
      <circle {...ring} />
      <path d="M3.7 6.2 L5.3 7.8 L8.4 4.5" fill="none" stroke="currentColor" strokeWidth={1.4} />
    </>
  ),
  cancelled: (
    <>
      <circle {...ring} />
      <path d="M2.6 9.4 L9.4 2.6" stroke="currentColor" strokeWidth={1.5} />
    </>
  ),
  conflict: <path d="M6 .5 L11.8 11 H.2 Z" fill="currentColor" />,
};

/** The bare shape, for places that already say the word. */
export function MarkShape({ status, size }: { status: BookingStatus; size?: number }) {
  // The tick needs a little more room to be read.
  const px = size ?? (status === "conflict" ? 13 : status === "noBooking" ? 12 : 10);
  return (
    <svg className={styles.shape} width={px} height={px} viewBox="0 0 12 12" aria-hidden="true">
      {shapes[status]}
    </svg>
  );
}

/**
 * How certain something is. In a list the mark stands alone at the right edge: `tip` is its tooltip
 * and accessible name, and says what helps ("Booked · DEMO-OSA-3307"); for a Conflict, why. With
 * children, or `word`, the text stands beside it: on pages about one thing.
 */
export function StatusMark({
  status,
  tip,
  word,
  past,
  children,
}: {
  status: BookingStatus;
  tip?: string;
  word?: boolean;
  /** Behind you: grey. */
  past?: boolean;
  children?: ReactNode;
}) {
  const tone = `${status === "conflict" ? styles.problem : past ? styles.past : ""}`;
  if (word || children !== undefined)
    return (
      <span className={`${styles.mark} ${styles.withWord} ${tone}`}>
        <MarkShape status={status} />
        <span>{children ?? statusText[status]}</span>
      </span>
    );
  const name = tip ?? statusText[status];
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- drawn in CSS, so there is no img
    <span className={`${styles.mark} ${styles.alone} ${tone}`} role="img" aria-label={name} data-tip={name}>
      <MarkShape status={status} />
    </span>
  );
}
