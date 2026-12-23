import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Icon } from "../components/Icon.tsx";
import styles from "./PageShell.module.css";

/** The frame of a page outside a Trip: the top bar with where it leads back to, or the mark. */
export function PageShell({
  back,
  status,
  menu,
  children,
}: {
  back?: { label: string; link: LinkProps };
  /** The sync mark. */
  status?: ReactNode;
  menu?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        {back ? (
          <Link {...back.link} className={styles.back}>
            <Icon name="arrow_back" size={20} />
            <span>{back.label}</span>
          </Link>
        ) : (
          <span className={styles.brand}>
            <img src="/favicon.svg" width={30} height={30} alt="" />
            Travelog
          </span>
        )}
        <div className={styles.end}>
          {status}
          {menu}
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

/** One thing to do and nothing around it, such as signing in: the mark, then what it is about. */
export function SinglePage({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <main className={styles.single}>
      <section aria-labelledby={labelledBy}>
        <img src="/favicon.svg" width={56} height={56} alt="" />
        {children}
      </section>
    </main>
  );
}
