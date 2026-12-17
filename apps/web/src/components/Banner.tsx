import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import styles from "./Banner.module.css";

export type BannerTone = "neutral" | "info" | "conflict";

const defaultIcon: Record<BannerTone, string> = { neutral: "cloud_off", info: "sync", conflict: "warning" };

/**
 * Stays up while something is still true: offline (neutral), syncing (info), Conflicts.
 * Sits under the top bar.
 */
export function Banner({
  tone = "neutral",
  icon,
  children,
  action,
}: {
  tone?: BannerTone;
  icon?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`${styles.banner} ${styles[tone]}`} role={tone === "conflict" ? "alert" : "status"}>
      <Icon name={icon ?? defaultIcon[tone]} filled={tone === "conflict"} size={20} />
      <span className={styles.text}>{children}</span>
      {action}
    </div>
  );
}
