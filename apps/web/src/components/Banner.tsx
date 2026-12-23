import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { MarkShape } from "./StatusMark.tsx";
import styles from "./Banner.module.css";

export type BannerTone = "neutral" | "problem";

/**
 * Stays up under the top bar while something is still true: a Conflict (`problem`), a new version,
 * a suggestion. In a problem's text, <b> is red.
 */
export function Banner({
  tone = "neutral",
  icon = "info",
  children,
  action,
}: {
  tone?: BannerTone;
  icon?: string;
  children: ReactNode;
  /** A text button. */
  action?: ReactNode;
}) {
  return (
    <div className={`${styles.banner} ${styles[tone] ?? ""}`} role={tone === "problem" ? "alert" : "status"}>
      {tone === "problem" ? <MarkShape status="conflict" size={13} /> : <Icon name={icon} size={18} />}
      <span className={styles.text}>{children}</span>
      {action}
    </div>
  );
}
