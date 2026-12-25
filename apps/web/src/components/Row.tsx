import type { ReactNode } from "react";
import { ideaCategoryIcons, transportIcons } from "../design/tokens.ts";
import { DoneBox } from "./DoneBox.tsx";
import { Icon } from "./Icon.tsx";
import type { IdeaCategory } from "./Labels.tsx";
import { Separated } from "./Separated.tsx";
import { MarkShape } from "./StatusMark.tsx";
import styles from "./Row.module.css";

/** A place name in local script, tagged with its language so the right Noto face is used. */
export type LocalName = { text: string; lang: "ja" | "ko" | "zh-Hans" | (string & {}) };

export function PlaceName({ name, local }: { name: string; local?: LocalName }) {
  return (
    <>
      {name}
      {local && (
        <>
          {" "}
          <span lang={local.lang} className={styles.local}>
            {local.text}
          </span>
        </>
      )}
    </>
  );
}

export type ListRowProps = {
  /** The time, in a column down the list. */
  leading?: ReactNode;
  /** The icon before the title. */
  media?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  /** Last item: a status mark or one action, in one column down the list. */
  trailing?: ReactNode;
  /** A drag handle, from SortableList. */
  handle?: ReactNode;
  /** Makes the whole row open something (a detail pane); the title becomes the button. */
  onSelect?: () => void;
  /** On panel, across the full width of the pane. */
  selected?: boolean;
  /** Muted text for done or skipped rows. */
  tone?: "default" | "muted";
  className?: string;
};

/** A title and one second line, the time or an icon on the left, a mark or one action on the right. */
export function ListRow({
  leading,
  media,
  title,
  meta,
  trailing,
  handle,
  onSelect,
  selected,
  tone = "default",
  className,
}: ListRowProps) {
  const classes = [styles.row, selected && styles.selected, tone === "muted" && styles.mutedRow, className]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={classes}>
      {leading !== undefined && <span className={styles.leading}>{leading}</span>}
      {media}
      <span className={styles.text}>
        {onSelect ? (
          <button
            type="button"
            className={`${styles.title} ${styles.rowButton}`}
            aria-current={selected || undefined}
            onClick={onSelect}
          >
            {title}
          </button>
        ) : (
          <span className={styles.title}>{title}</span>
        )}
        {meta && <span className={styles.meta}>{meta}</span>}
      </span>
      {trailing && (
        <span className={styles.trailing} data-no-drag>
          {trailing}
        </span>
      )}
      {handle && <span className={styles.handle}>{handle}</span>}
    </div>
  );
}

export type VisitState = "default" | "nextUp" | "done" | "skipped";

export type VisitRowProps = {
  /** Estimated arrival `HH:MM`, or the Anchor's fixed time. */
  time?: string;
  category: IdeaCategory;
  /** The category in words, for its icon. */
  categoryLabel?: string;
  /** Its number on the map. */
  number?: number;
  name: string;
  local?: LocalName;
  meta?: ReactNode;
  state?: VisitState;
  /** A fixed time (a reservation, a timed ticket, a departure): a lock under the time. */
  anchor?: boolean;
  /** The time just changed (a reorder moved it); marked for a few seconds. */
  timeChanged?: boolean;
  /** Shown instead of `meta`, in red: "Arrives 10 min before it closes". */
  warning?: string;
  /** An offline edit that the server doesn't have yet. */
  waiting?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  /** Shows the box that marks it done. */
  onToggleDone?: () => void;
  /** Its day is over: the box, once ticked, is grey. */
  past?: boolean;
  trailing?: ReactNode;
  handle?: ReactNode;
};

/** A Visit in a Day Plan: time, category, name and second line, done box, menu and drag handle. */
export function VisitRow({
  time,
  category,
  categoryLabel,
  number,
  name,
  local,
  meta,
  state = "default",
  anchor,
  timeChanged,
  warning,
  waiting,
  selected,
  onSelect,
  onToggleDone,
  past,
  trailing,
  handle,
}: VisitRowProps) {
  const done = state === "done";
  const skipped = state === "skipped";
  const leading = time !== undefined && (
    <>
      <span className={timeChanged ? `${styles.time} ${styles.timeChanged}` : styles.time}>{time}</span>
      {anchor && <Icon name="lock" size={14} className={styles.icon} label={`Fixed at ${time}`} />}
    </>
  );
  const title = (
    <span className={skipped ? styles.struck : undefined}>
      {number !== undefined && `${number}. `}
      <PlaceName name={name} local={local} />
    </span>
  );
  const says = warning ? (
    <span className={styles.warning}>
      <MarkShape status="conflict" size={11} />
      {warning}
    </span>
  ) : skipped ? (
    "Skipped"
  ) : (
    meta
  );
  const metaLine = (says || waiting || state === "nextUp") && (
    <Separated
      parts={[
        state === "nextUp" && <span className={styles.now}>Next up</span>,
        says,
        waiting && (
          <span className={styles.waiting}>
            <Icon name="cloud_upload" size={16} />
            waiting
          </span>
        ),
      ]}
    />
  );
  const box = onToggleDone && <DoneBox name={name} done={done} onToggle={onToggleDone} past={past} />;
  return (
    <ListRow
      leading={leading || undefined}
      media={
        <Icon
          // With a box at the other end one tick is enough.
          name={done && !box ? "check" : ideaCategoryIcons[category]}
          className={styles.icon}
          label={done && !box ? "Done" : categoryLabel}
        />
      }
      title={title}
      meta={metaLine || undefined}
      trailing={
        box || trailing ? (
          <>
            {box}
            {trailing}
          </>
        ) : undefined
      }
      handle={handle}
      onSelect={onSelect}
      selected={selected}
      tone={done || skipped ? "muted" : "default"}
      className={state === "nextUp" ? styles.nextUp : undefined}
    />
  );
}

export type HopMode = keyof typeof transportIcons;

/**
 * The travel between two Day Plan entries: how, as an icon, and how long, `≈` for an estimate. With
 * `onChange` the line is a button with a small arrow that leads to the choices.
 */
export function HopRow({
  mode,
  how,
  text,
  estimate,
  onChange,
  plain,
}: {
  mode: HopMode;
  /** The way of travel in words, for the icon: "By transit". */
  how: string;
  text: string;
  estimate?: boolean;
  onChange?: () => void;
  /** Without the indent of a Day Plan, e.g. in Next up. */
  plain?: boolean;
}) {
  const line = (
    <>
      {estimate && <span title="Estimate">≈ </span>}
      {text}
    </>
  );
  return (
    <div className={plain ? `${styles.hop} ${styles.plainHop}` : styles.hop}>
      <Icon name={transportIcons[mode]} size={18} className={styles.hopIcon} label={how} />
      {onChange ? (
        <button
          type="button"
          className={styles.hopButton}
          aria-label={`${how}, ${text}: change`}
          data-tip="Change how you get there"
          onClick={onChange}
        >
          <span>{line}</span>
          <Icon name="expand_more" size={16} />
        </button>
      ) : (
        <span>{line}</span>
      )}
    </div>
  );
}
