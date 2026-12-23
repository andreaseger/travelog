import { CopyButton, IconButton, TextField } from "../../components/index.ts";
import styles from "./Settings.module.css";

/** A secret or long URL in a read-only field that copies it. */
export function CopyField({ label, value, opens }: { label: string; value: string; opens?: boolean }) {
  return (
    <TextField
      label={label}
      value={value}
      readOnly
      onFocus={(event) => event.currentTarget.select()}
      suffix={
        <span className={styles.inField}>
          {opens && (
            <IconButton
              icon="open_in_new"
              label={`Open the ${label}`}
              onClick={() => window.open(value, "_blank", "noopener")}
            />
          )}
          <CopyButton what={label} value={value} />
        </span>
      }
    />
  );
}
