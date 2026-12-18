import type { ReactNode } from "react";
import { transportIcons } from "../design/tokens.ts";
import { Icon } from "./Icon.tsx";
import { Pictogram, type IdeaCategory } from "./Pictogram.tsx";
import { Separated } from "./Separated.tsx";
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
  /** Mono time or a small icon in the left column. */
  leading?: ReactNode;
  /** A pictogram or Stop code. */
  media?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  /** Last item: a status chip or an action. Its right edge lines up down the list. */
  trailing?: ReactNode;
  /** A drag handle, from SortableList. */
  handle?: ReactNode;
  /** Makes the whole row open something (a detail pane); the title becomes the button. */
  onSelect?: () => void;
  /** A selected row stretches its background outwards instead of moving its content in. */
  selected?: boolean;
  /** Muted text for done or skipped rows. */
  tone?: "default" | "muted";
  className?: string;
};

/** One line of title and one of meta, a mono time on the left, the trailing chip or action on the right. */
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
  stop: number;
  category: IdeaCategory;
  name: string;
  local?: LocalName;
  meta?: ReactNode;
  state?: VisitState;
  /** A fixed time: a reservation, a timed ticket, a departure. */
  anchor?: boolean;
  /** The time just changed (a reorder moved it); marked for a few seconds. */
  timeChanged?: boolean;
  /** Shown instead of the meta line, in red: "Arrives 10 min before it closes". */
  warning?: string;
  /** An offline edit that the server doesn't have yet. */
  waiting?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  /** Shows the done tick button. */
  onToggleDone?: () => void;
  trailing?: ReactNode;
  handle?: ReactNode;
};

/** A Visit in a Day Plan: time, pictogram in the Stop colour, name and meta, done tick or chip, drag handle. */
export function VisitRow({
  time,
  stop,
  category,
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
  trailing,
  handle,
}: VisitRowProps) {
  const done = state === "done";
  const skipped = state === "skipped";
  const leading =
    time === undefined ? undefined : state === "nextUp" ? (
      <span className={styles.timeNow}>{time}</span>
    ) : (
      <span className={timeChanged ? `${styles.time} ${styles.timeChanged}` : styles.time}>{time}</span>
    );
  const title = (
    <span className={skipped ? styles.struck : undefined}>
      <PlaceName name={name} local={local} />
      {anchor && <Icon name="schedule" size={16} className={styles.anchor} label="Anchor: fixed time" />}
    </span>
  );
  const metaLine = warning ? (
    <span className={styles.warning}>
      <Icon name="warning" filled size={16} />
      {warning}
    </span>
  ) : (
    (meta || waiting || skipped) && (
      <Separated
        parts={[
          skipped ? "Skipped" : meta,
          waiting && (
            <span className={styles.waiting}>
              <Icon name="cloud_sync" size={16} />
              waiting
            </span>
          ),
        ]}
      />
    )
  );
  const tick = onToggleDone && (
    <button
      type="button"
      className={styles.tick}
      aria-pressed={done}
      aria-label={`${name} done`}
      onClick={onToggleDone}
    >
      <Icon name="check" size={22} />
    </button>
  );
  return (
    <ListRow
      leading={leading}
      media={<Pictogram category={category} stop={stop} muted={done || skipped} />}
      title={title}
      meta={metaLine}
      trailing={
        tick || trailing ? (
          <>
            {trailing}
            {tick}
          </>
        ) : undefined
      }
      handle={handle}
      onSelect={onSelect}
      selected={selected}
      tone={done || skipped ? "muted" : "default"}
    />
  );
}

export type HopMode = keyof typeof transportIcons;

/**
 * The travel between two Day Plan entries: mode and duration, `≈` for an estimate,
 * and an optional action such as Change.
 */
export function HopRow({
  mode,
  text,
  estimate,
  action,
  plain,
}: {
  mode: HopMode;
  text: string;
  estimate?: boolean;
  action?: ReactNode;
  /** Without the indent and hairline of a Day Plan, e.g. inside the Next up card. */
  plain?: boolean;
}) {
  return (
    <div className={plain ? `${styles.hop} ${styles.plainHop}` : styles.hop}>
      <Icon name={transportIcons[mode]} size={16} />
      <span className={styles.hopText}>
        {estimate && <span title="Estimate">≈ </span>}
        {text}
      </span>
      {action}
    </div>
  );
}
