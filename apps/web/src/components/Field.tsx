import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Icon } from "./Icon.tsx";
import { MarkShape } from "./StatusMark.tsx";
import styles from "./Field.module.css";

type FieldFrameProps = {
  label: string;
  hint?: ReactNode;
  /** Names the problem; turns the field red and is read with it. */
  error?: string;
};

function useFieldIds(error?: string, hint?: ReactNode) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined;
  return { id, hintId, errorId, describedBy };
}

function Messages({
  hint,
  error,
  hintId,
  errorId,
}: {
  hint?: ReactNode;
  error?: string;
  hintId: string;
  errorId: string;
}) {
  return (
    <>
      {error && (
        <span id={errorId} className={styles.error}>
          <MarkShape status="conflict" size={11} />
          {error}
        </span>
      )}
      {hint && (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      )}
    </>
  );
}

export type TextFieldProps = FieldFrameProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & {
    ref?: Ref<HTMLInputElement>;
    /** Leading icon, e.g. `search`. */
    icon?: string;
    /** Trailing content inside the field, e.g. a currency or a shortcut. */
    suffix?: ReactNode;
  };

/** A 44 px input on panel, with its label above, an optional hint and an error that names the problem. */
export function TextField({ label, hint, error, icon, suffix, className, ...input }: TextFieldProps) {
  const { id, hintId, errorId, describedBy } = useFieldIds(error, hint);
  return (
    <div className={className ? `${styles.field} ${className}` : styles.field}>
      <label htmlFor={input.id ?? id} className={styles.label}>
        {label}
      </label>
      <div
        className={styles.box}
        data-invalid={error ? "" : undefined}
        data-disabled={input.disabled ? "" : undefined}
      >
        {icon && <Icon name={icon} size={18} className={styles.leading} />}
        <input
          id={id}
          {...input}
          className={styles.control}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        {suffix && <span className={styles.suffix}>{suffix}</span>}
      </div>
      <Messages hint={hint} error={error} hintId={hintId} errorId={errorId} />
    </div>
  );
}

export type TextAreaProps = FieldFrameProps & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function TextArea({ label, hint, error, className, rows = 4, ...textarea }: TextAreaProps) {
  const { id, hintId, errorId, describedBy } = useFieldIds(error, hint);
  return (
    <div className={className ? `${styles.field} ${className}` : styles.field}>
      <label htmlFor={textarea.id ?? id} className={styles.label}>
        {label}
      </label>
      <div className={`${styles.box} ${styles.areaBox}`} data-invalid={error ? "" : undefined}>
        <textarea
          id={id}
          rows={rows}
          {...textarea}
          className={`${styles.control} ${styles.area}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
      </div>
      <Messages hint={hint} error={error} hintId={hintId} errorId={errorId} />
    </div>
  );
}

export type SelectProps = FieldFrameProps &
  SelectHTMLAttributes<HTMLSelectElement> & {
    icon?: string;
  };

/** A native select (the phone's own picker), styled like the inputs. */
export function Select({ label, hint, error, icon, className, children, ...select }: SelectProps) {
  const { id, hintId, errorId, describedBy } = useFieldIds(error, hint);
  return (
    <div className={className ? `${styles.field} ${className}` : styles.field}>
      <label htmlFor={select.id ?? id} className={styles.label}>
        {label}
      </label>
      <div
        className={styles.box}
        data-invalid={error ? "" : undefined}
        data-disabled={select.disabled ? "" : undefined}
      >
        {icon && <Icon name={icon} size={18} className={styles.leading} />}
        <select
          id={id}
          {...select}
          className={`${styles.control} ${styles.select}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        >
          {children}
        </select>
        <Icon name="expand_more" size={20} className={styles.chevron} />
      </div>
      <Messages hint={hint} error={error} hintId={hintId} errorId={errorId} />
    </div>
  );
}

/** Looks like a field and opens what it is changed with, such as a calendar. */
export function PickField({
  label,
  value,
  icon,
  open,
  onClick,
}: {
  label: string;
  value: string;
  icon: string;
  open: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <span id={id} className={styles.label}>
        {label}
      </span>
      <button
        type="button"
        className={`${styles.box} ${styles.pick}`}
        aria-labelledby={`${id} ${id}-value`}
        aria-expanded={open}
        onClick={onClick}
      >
        <span id={`${id}-value`} className={styles.picked}>
          {value}
        </span>
        <Icon name={icon} size={20} />
      </button>
    </div>
  );
}
