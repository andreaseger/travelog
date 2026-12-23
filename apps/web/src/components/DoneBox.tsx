import styles from "./DoneBox.module.css";

/** The box that marks a Visit done, or not yet done again: empty is not done, ink with a tick is done, grey on a day behind you. */
export function DoneBox({
  name,
  done,
  onToggle,
  past,
  tooltip = true,
}: {
  /** What is done: "Fushimi Inari". */
  name: string;
  done: boolean;
  onToggle: () => void;
  /** Its day is over. */
  past?: boolean;
  tooltip?: boolean;
}) {
  return (
    <input
      type="checkbox"
      className={styles.box}
      data-past={past || undefined}
      aria-label={`${name} done`}
      data-tip={tooltip ? (done ? "Not done yet" : "Mark done") : undefined}
      checked={done}
      onChange={onToggle}
    />
  );
}
