import { SEGMENT_MODE_LABEL } from "@travelog/domain/rules";
import { Icon } from "../../components/Icon.tsx";
import type { SegmentMode } from "../../data/route.ts";
import { transportIcons } from "../../design/tokens.ts";
import styles from "./ModePicker.module.css";

const modes = Object.keys(SEGMENT_MODE_LABEL) as SegmentMode[];

/**
 * How a Leg Option means to travel, picked with one tap: a row of pictogram chips. Tapping the
 * pressed one clears it again, so "none" is one tap away too.
 */
export function ModePicker({
  value,
  onChange,
  label = "Mode",
}: {
  value: SegmentMode | null;
  onChange: (mode: SegmentMode | null) => void;
  /** For screen readers, when more than one picker shows: "Mode of KTX 09:00". */
  label?: string;
}) {
  return (
    <fieldset className={styles.picker} aria-label={label}>
      <legend className={styles.legend}>Mode</legend>
      <div className={styles.chips}>
        {modes.map((mode) => (
          <button
            key={mode}
            type="button"
            className={styles.chip}
            aria-pressed={mode === value}
            onClick={() => onChange(mode === value ? null : mode)}
          >
            <Icon name={transportIcons[mode]} filled size={18} />
            <span>{SEGMENT_MODE_LABEL[mode]}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * One tap adds a Leg Option travelling by that mode ("Train"), before anything is known about
 * it. The full form stays for Options with a title, price or Segments.
 */
export function ModeQuickAdd({
  onPick,
  busy,
}: {
  onPick: (mode: SegmentMode) => void;
  /** The mode being added, while its request runs. */
  busy?: SegmentMode | null;
}) {
  return (
    <fieldset className={styles.picker} aria-label="Add a Leg Option by mode">
      <legend className={styles.legend}>Add a Leg Option by</legend>
      <div className={styles.chips}>
        {modes.map((mode) => (
          <button
            key={mode}
            type="button"
            className={styles.chip}
            disabled={!!busy}
            aria-busy={busy === mode || undefined}
            onClick={() => onPick(mode)}
          >
            <Icon name={transportIcons[mode]} filled size={18} />
            <span>{SEGMENT_MODE_LABEL[mode]}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
