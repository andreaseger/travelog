import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import styles from "./EmptyState.module.css";

/** What an empty list is for and how to fill it: an ink tile, a title, a line and one or two actions. */
export function EmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      <span className={styles.tile} aria-hidden="true">
        <Icon name={icon} filled size={32} />
      </span>
      <h3 className={styles.title}>{title}</h3>
      {children && <p className={styles.text}>{children}</p>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
