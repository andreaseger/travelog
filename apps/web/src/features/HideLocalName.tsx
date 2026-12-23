import styles from "./route/Route.module.css";

/** Keeps one place's local name out of the app, whatever the Trip shows. */
export function HideLocalName({
  hidden,
  onChange,
}: {
  hidden: boolean;
  onChange: (hidden: boolean) => void;
}) {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={hidden} onChange={(event) => onChange(event.target.checked)} />
      <span>
        Hide this local name
        <small>Show driver still uses it.</small>
      </span>
    </label>
  );
}
