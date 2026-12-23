import styles from "./Loading.module.css";

/** Panel-coloured bars where rows will be, after 0.3 s: most things are there sooner. */
export function Loading({ label = "Loading…", rows = 3 }: { label?: string; rows?: number }) {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an output holds the result of a form
    <div className={styles.loading} role="status">
      <span className={styles.label}>{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={styles.row} aria-hidden="true">
          <span className={styles.icon} />
          <span className={styles.title} />
          <span className={styles.meta} />
        </span>
      ))}
    </div>
  );
}
