import { SEGMENT_MODE_LABEL } from "@travelog/domain/rules";
import { Icon } from "../../components/Icon.tsx";
import type { SegmentMode } from "../../data/route.ts";
import { transportIcons } from "../../design/tokens.ts";
import styles from "./ModePicker.module.css";

const modes = Object.keys(SEGMENT_MODE_LABEL) as SegmentMode[];

/**
 * A Leg Option's mode, picked with one tap: a row of pictogram chips. With `clearable`, tapping
 * the pressed one clears it again.
 */
export function ModePicker({
  value,
  onChange,
  label = "Mode",
  clearable = false,
}: {
  value: SegmentMode | null;
  onChange: (mode: SegmentMode | null) => void;
  /** The visible legend, and the group's name for screen readers. */
  label?: string;
  clearable?: boolean;
}) {
  return (
    <fieldset className={styles.picker}>
      <legend className={styles.legend}>{label}</legend>
      <div className={styles.chips}>
        {modes.map((mode) => (
          <button
            key={mode}
            type="button"
            className={styles.chip}
            aria-pressed={mode === value}
            onClick={() => onChange(mode === value ? (clearable ? null : mode) : mode)}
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
 * One tap adds a Leg Option travelling by that mode ("Train"), before anything is known about it.
 */
export function ModeQuickAdd({
  label,
  onPick,
  busy,
}: {
  /** "How do you plan to travel?" */
  label: string;
  onPick: (mode: SegmentMode) => void;
  /** The mode being added, while its request runs. */
  busy?: SegmentMode | null;
}) {
  return (
    <fieldset className={styles.picker}>
      <legend className={styles.legend}>{label}</legend>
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
