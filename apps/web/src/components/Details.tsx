import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./Button.tsx";
import { Icon } from "./Icon.tsx";
import { SectionTitle } from "./Labels.tsx";
import type { LocalName } from "./Row.tsx";
import styles from "./Details.module.css";

// What a detail pane and the phone's sheet of the same are made of: what it is, its name, its facts, and
// what you can do, in parts with a hairline between them.

/**
 * For details that open beside a list and a map: closed while the focus is in them, they give it back
 * to what opened them. `subject` is what they show, as another row can put its own in their place.
 */
export function useReturnFocus(subject: string) {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    if (from && from !== document.body && !from.closest("[data-details]")) opener.current = from;
  }, [subject]);
  useEffect(
    () => () =>
      void requestAnimationFrame(() => {
        if (opener.current?.isConnected && document.activeElement === document.body)
          opener.current.focus({ preventScroll: true });
      }),
    [],
  );
}

/** The column all of it stands in, up to the edges of the pane or sheet. */
export function Details({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return (
    <div className={styles.details} data-details="">
      <FormPlace value={place}>{children}</FormPlace>
      <div ref={setPlace} className={styles.formPlace} />
    </div>
  );
}

const FormPlace = createContext<HTMLElement | null>(null);

/**
 * A form that belongs to a part of the details. Inside `Details` it takes their place, under their
 * heading and its own `title`, until it is gone again; anywhere else it stands where it is written.
 */
export function DetailForm({ title, children }: { title: string; children: ReactNode }) {
  const place = use(FormPlace);
  if (!place) return children;
  return createPortal(
    <TakeOver title={title} place={place}>
      {children}
    </TakeOver>,
    place,
  );
}

function TakeOver({ title, place, children }: { title: string; place: HTMLElement; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Read before the form pushes the rest aside, which would move both.
  const [before] = useState(() => ({
    scroller: scrollerOf(place),
    top: scrollerOf(place)?.scrollTop ?? 0,
    focus: document.activeElement as HTMLElement | null,
  }));
  // Open at the top, and on closing go back to where you were, also with the keyboard.
  useEffect(() => {
    const { scroller, top, focus } = before;
    scroller?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
    return () =>
      void requestAnimationFrame(() => {
        scroller?.scrollTo({ top });
        if (focus?.isConnected && document.activeElement === document.body)
          focus.focus({ preventScroll: true });
      });
  }, [before]);
  return (
    <section className={styles.takeOver} aria-label={title}>
      <h3 ref={heading} tabIndex={-1} className={styles.formTitle}>
        {title}
      </h3>
      {children}
    </section>
  );
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  let at = element.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at;
}

/** "Idea · Temple" in small, what to do with it as icons, then its name and its local name. */
export function DetailHead({
  icon,
  kind,
  title,
  local,
  meta,
  actions,
  back,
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
  /** The way back to the details these took the place of: "Back to Osaka". */
  back?: { label: string; onClick: () => void };
  /** `h1` when the page is about nothing else. */
  as?: "h1" | "h2";
  onClose?: () => void;
}) {
  return (
    <header className={styles.head}>
      <div className={styles.kindLine}>
        {back && (
          <span className={styles.back}>
            <IconButton icon="arrow_back" label={back.label} onClick={back.onClick} />
          </span>
        )}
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
  id,
  title,
  count,
  label = title,
  action,
  children,
}: {
  id?: string;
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
    <section id={id} className={styles.section} aria-label={label}>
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
