import { useEffect, useEffectEvent, useRef, useState } from "react";
import { TextField, type MenuItem } from "../../components/index.ts";
import { useSetDayTitle, titleId } from "../../data/day.ts";
import { useWaitingIds } from "../../data/offline.ts";
import type { DayContext } from "./context.ts";
import styles from "./DayTitle.module.css";

/** As long as the server takes it. */
const LONGEST = 120;

/**
 * The title of a day ("Imperial core on foot") for its header, where it is also typed, and the menu
 * item that starts that. A day without a title shows nothing: the menu is the way to one.
 */
export function useDayTitle(ctx: DayContext) {
  const { date } = ctx;
  const title = ctx.day?.title ?? null;
  // By date, so that another day doesn't open with the field of this one.
  const [typing, setTyping] = useState<string | null>(null);
  if (typing !== null && typing !== date) setTyping(null);
  const item: MenuItem = {
    id: "title",
    label: title ? "Change the title" : "Add a title",
    icon: "edit",
    onSelect: () => setTyping(date),
  };
  const line =
    typing === date ? (
      <TitleField key={date} ctx={ctx} title={title} onClose={() => setTyping(null)} />
    ) : title ? (
      <TitleLine tripId={ctx.tripId} date={date} title={title} onEdit={() => setTyping(date)} />
    ) : null;
  return { item, line };
}

function TitleLine({
  tripId,
  date,
  title,
  onEdit,
}: {
  tripId: string;
  date: string;
  title: string;
  onEdit: () => void;
}) {
  const waiting = useWaitingIds().has(titleId(tripId, date));
  return (
    <p className={styles.line}>
      <button type="button" className={styles.title} data-tip="Change the title" onClick={onEdit}>
        {title}
      </button>
      {waiting && <span className={styles.waiting}>waiting</span>}
    </p>
  );
}

/** Saves on Enter and on leaving it, Escape leaves the title as it was. */
function TitleField({ ctx, title, onClose }: { ctx: DayContext; title: string | null; onClose: () => void }) {
  const save = useSetDayTitle(ctx.tripId);
  const [text, setText] = useState(title ?? "");
  // Taking the field away makes the browser leave it once more.
  const closed = useRef(false);
  const saveText = () => {
    const next = text.trim() || null;
    if (next !== title) save.mutate({ date: ctx.date, title: next });
  };
  const close = (keep: boolean) => {
    if (closed.current) return;
    closed.current = true;
    if (keep) saveText();
    onClose();
  };
  // A swipe to the next day takes the field away without leaving it first.
  const onGone = useEffectEvent(() => {
    if (!closed.current) saveText();
  });
  useEffect(() => () => onGone(), []);
  return (
    <div className={styles.field} data-no-swipe="">
      <TextField
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- it opens because someone asked for it
        autoFocus
        label="Title of the day"
        placeholder="Imperial core on foot"
        hint={title ? "Leave it empty for no title" : undefined}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={LONGEST}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => close(true)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") close(true);
          if (event.key === "Escape") close(false);
        }}
      />
    </div>
  );
}
