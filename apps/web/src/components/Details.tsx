import type { ReactNode } from "react";
import { IconButton } from "./Button.tsx";
import { Icon } from "./Icon.tsx";
import { SectionTitle } from "./Labels.tsx";
import type { LocalName } from "./Row.tsx";
import styles from "./Details.module.css";

// What a detail pane and the phone's sheet of the same are made of: what it is, its name, its facts, and
// what you can do, in parts with a hairline between them.

/** The column all of it stands in, up to the edges of the pane or sheet. */
export function Details({ children }: { children: ReactNode }) {
  return <div className={styles.details}>{children}</div>;
}

/** "Idea · Temple" in small, what to do with it as icons, then its name and its local name. */
export function DetailHead({
  icon,
  kind,
  title,
  local,
  meta,
  actions,
  as: Title = "h2",
  onClose,
}: {
  icon?: string;
  /** What it is: "Idea · Temple". */
  kind: ReactNode;
  title: ReactNode;
  local?: LocalName;
  /** One line under the name. */
  meta?: ReactNode;
  /** Icon buttons, before the one to close. */
  actions?: ReactNode;
  /** `h1` when the page is about nothing else. */
  as?: "h1" | "h2";
  onClose?: () => void;
}) {
  return (
    <header className={styles.head}>
      <div className={styles.kindLine}>
        <span className={styles.kind}>
          {icon && <Icon name={icon} size={18} />}
          {kind}
        </span>
        {actions}
        {onClose && <IconButton icon="close" label="Close details" onClick={onClose} />}
      </div>
      <Title className={styles.title}>{title}</Title>
      {local && (
        <p lang={local.lang} className={styles.local}>
          {local.text}
        </p>
      )}
      {meta && <p className={styles.meta}>{meta}</p>}
    </header>
  );
}

/** The heading of a form or another pane that is not about one thing: "New Stop". */
export function PaneHead({ title, onClose }: { title: string; onClose?: () => void }) {
  return (
    <header className={styles.paneHead}>
      <h2 className={styles.paneTitle}>{title}</h2>
      {onClose && <IconButton icon="close" label="Close details" onClick={onClose} />}
    </header>
  );
}

export type Fact = { label: string; value: ReactNode };

/** Labels and values in two columns. Leave out what is empty. */
export function Facts({ facts }: { facts: readonly (Fact | false | null | undefined | "")[] }) {
  const shown = facts.filter((f) => !!f);
  if (!shown.length) return null;
  return (
    <dl className={styles.facts}>
      {shown.map(({ label, value }) => (
        <div key={label} className={styles.fact}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A part of the details below the facts, with a hairline above. */
export function DetailSection({
  title,
  count,
  label = title,
  action,
  children,
}: {
  /** Its heading; without one it is just set apart. */
  title?: string;
  /** Shown after the heading, muted. */
  count?: number;
  /** Names it for screen readers when it isn't the heading. */
  label?: string;
  /** Beside the heading, such as `+`. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className={styles.section} aria-label={label}>
      {title && (
        <div className={styles.sectionHead}>
          <SectionTitle as="h3" count={count}>
            {title}
          </SectionTitle>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** What to do with it, as words side by side, at the end of the details. */
export function DetailActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}
