import { IconButton, TextField, useToast } from "../../components/index.ts";
import styles from "./Settings.module.css";

/** A secret or long URL in a read-only field that copies it. */
export function CopyField({ label, value, opens }: { label: string; value: string; opens?: boolean }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.show({ message: `${label} copied` });
    } catch {
      toast.show({ message: `Couldn't copy: select the ${label} and copy it by hand` });
    }
  };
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
          <IconButton icon="content_copy" label={`Copy the ${label}`} onClick={copy} />
        </span>
      }
    />
  );
}
