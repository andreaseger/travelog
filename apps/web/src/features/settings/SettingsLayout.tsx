import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./Settings.module.css";

export type SettingsSection = {
  /** Its anchor, also to link to it. */
  id: string;
  title: string;
  /** One sentence below the title. */
  text?: ReactNode;
  content: ReactNode;
};

/** How far below the top bar a section's title counts as the one being read. */
const READING = 160;

/**
 * A settings page: the names of its sections at the left, each section with its name in a first column
 * and its fields in the second. On the phone one below the other, without the names at the left.
 */
export function SettingsLayout({
  title,
  text,
  sections,
  inTrip,
}: {
  title: string;
  text: ReactNode;
  /** Inside a Trip's frame, whose phone version brings the room at the sides. */
  inTrip?: boolean;
  sections: readonly SettingsSection[];
}) {
  const [current, pick] = useCurrentSection(sections.map((s) => s.id));
  return (
    <div className={styles.layout} data-in-trip={inTrip || undefined}>
      <nav className={styles.nav} aria-label="On this page">
        {sections.map((s) => (
          <Link
            key={s.id}
            to="."
            search
            hash={s.id}
            replace
            activeOptions={{ includeHash: true }}
            data-current={s.id === current || undefined}
            onClick={() => pick(s.id)}
          >
            {s.title}
          </Link>
        ))}
      </nav>
      <div className={styles.page}>
        <header className={styles.head}>
          <h1>{title}</h1>
          <p>{text}</p>
        </header>
        {sections.map((s) => (
          <section key={s.id} id={s.id} className={styles.section} aria-label={s.title}>
            <header>
              <h2>{s.title}</h2>
              {s.text && <p>{s.text}</p>}
            </header>
            <div className={styles.fields}>{s.content}</div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** The section being read; one that was picked counts even when it is too close to the end to reach the top. */
function useCurrentSection(ids: readonly string[]) {
  const [current, setCurrent] = useState(ids[0]);
  const jumped = useRef(0);
  const all = ids.join(" ");
  useEffect(() => {
    const onScroll = (event: Event) => {
      if (performance.now() - jumped.current < 400) return;
      const above = all.split(" ").filter((id) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        return top !== undefined && top < READING;
      });
      const pane = event.target instanceof Element ? event.target : document.documentElement;
      const linked = window.location.hash.slice(1);
      // At the end of the page a section that was linked to can't reach the top.
      const atEnd = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2;
      if (atEnd && all.split(" ").includes(linked)) setCurrent(linked);
      else setCurrent(above.at(-1) ?? all.split(" ")[0]);
    };
    // Captured: on a Trip's page a pane scrolls, not the window.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [all]);
  const pick = (id: string) => {
    jumped.current = performance.now();
    setCurrent(id);
  };
  return [current, pick] as const;
}

/** A named part of a section, such as the passkeys in Account. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.part} aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
