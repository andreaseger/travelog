import type { ReactNode } from "react";
import { SectionTitle } from "../../components/index.ts";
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
      <SectionTitle as={as}>{title}</SectionTitle>
      {children}
    </section>
  );
}
