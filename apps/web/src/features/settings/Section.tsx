import type { ReactNode } from "react";
import { LabelTab } from "../../components/index.ts";
import styles from "./Settings.module.css";

/** One titled block of a settings page. */
export function Section({
  title,
  as = "h2",
  children,
}: {
  title: string;
  as?: "h2" | "h3";
  children: ReactNode;
}) {
  return (
    <section className={styles.section} aria-label={title}>
      <LabelTab as={as}>{title}</LabelTab>
      {children}
    </section>
  );
}
