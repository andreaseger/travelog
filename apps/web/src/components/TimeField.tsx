import { useEffect, useRef, useState } from "react";
import { TextField, type TextFieldProps } from "./Field.tsx";
import { parseTime } from "./time.ts";

export type TimeFieldProps = Pick<TextFieldProps, "label" | "hint" | "required" | "disabled"> & {
  /** Its name in a form, which gets "HH:MM", or "" while it is empty. */
  name?: string;
  /** The saved time as "HH:MM"; a new one replaces what stands in the field. */
  value?: string | null;
  /** Called with a new time ("" once emptied) on leaving the field or with Enter. */
  onCommit?: (time: string) => void;
};

const WRONG = "Type a time from 0:00 to 23:59, such as 930 or 09:30";

/**
 * A time of day, always on the 24-hour clock: the browser's own time field follows the browser's
 * language instead. It takes "9", "930" and "09:30" and shows "09:30" on leaving it.
 */
export function TimeField({ name, value, onCommit, required, ...field }: TimeFieldProps) {
  const saved = value ?? "";
  const [state, setState] = useState({ saved, text: saved, wrong: false });
  if (state.saved !== saved) setState({ saved, text: saved, wrong: false });
  const { text, wrong } = state.saved === saved ? state : { text: saved, wrong: false };
  const time = text.trim() ? parseTime(text) : "";

  // A form isn't sent with something that is no time.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.setCustomValidity(time === null ? WRONG : ""), [time]);

  const finish = () => {
    if (time === null) return setState({ saved, text, wrong: true });
    // One that has to be there goes back to what it was.
    const next = !time && required && onCommit ? saved : time;
    setState({ saved, text: next, wrong: false });
    if (next !== saved) onCommit?.(next);
  };
  return (
    <>
      <TextField
        {...field}
        ref={input}
        inputMode="numeric"
        autoComplete="off"
        placeholder="00:00"
        maxLength={7}
        required={required}
        value={text}
        error={wrong ? WRONG : undefined}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setState({ saved, text: event.target.value, wrong: false })}
        onBlur={finish}
        onKeyDown={(event) => event.key === "Enter" && finish()}
      />
      {name && <input type="hidden" name={name} value={time ?? ""} />}
    </>
  );
}
