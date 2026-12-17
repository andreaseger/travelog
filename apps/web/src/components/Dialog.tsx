import { useEffect, useId, useRef, type ReactNode } from "react";
import { LabelTab } from "./Chip.tsx";
import styles from "./Dialog.module.css";

export type DialogProps = {
  open: boolean;
  /** Esc and Cancel both call this. */
  onClose: () => void;
  /** The small caps tab above the title, e.g. "Change nights". */
  label?: string;
  title: ReactNode;
  children?: ReactNode;
  /** Buttons, right-aligned: Cancel, then the one primary action. */
  actions: ReactNode;
};

/** Only for choices with consequences; everything else is a Menu. Modal, centred, over a scrim. */
export function Dialog({ open, onClose, label, title, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {open && (
        <div className={styles.body}>
          {label && <LabelTab>{label}</LabelTab>}
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          {children}
          <div className={styles.actions}>{actions}</div>
        </div>
      )}
    </dialog>
  );
}
