import { createFileRoute, Link } from "@tanstack/react-router";
import { AccountSettings } from "../features/settings/AccountSettings.tsx";
import { DefaultsSettings } from "../features/settings/DefaultsSettings.tsx";
import styles from "../features/settings/Settings.module.css";
import { requireSession } from "../lib/auth.ts";

export const Route = createFileRoute("/settings")({
  beforeLoad: requireSession,
  component: Page,
});

/** Two parts that never mix: what is yours alone, and what every Trip on this server starts from. */
function Page() {
  return (
    <main className={styles.page}>
      <div className={styles.head}>
        <Link to="/" className={styles.back}>
          All Trips
        </Link>
        <h1 className={styles.h1}>Settings</h1>
      </div>
      <section className={styles.part} aria-labelledby="yours">
        <h2 id="yours" className={styles.partTitle}>
          Yours
        </h2>
        <AccountSettings />
      </section>
      <section className={styles.part} aria-labelledby="defaults">
        <div className={styles.head}>
          <h2 id="defaults" className={styles.partTitle}>
            Defaults for all Trips
          </h2>
          <p className={styles.muted}>Every Trip uses these until it sets its own.</p>
        </div>
        <DefaultsSettings />
      </section>
    </main>
  );
}
