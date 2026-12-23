import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Button } from "../../components/Button.tsx";
import { StatusChip, StopCode, type BookingStatus } from "../../components/Chip.tsx";
import { Icon } from "../../components/Icon.tsx";
import { PlaceName } from "../../components/Row.tsx";
import { lineColourForStop, transportIcons } from "../../design/tokens.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationLocalName } from "../localName.ts";
import { formatDate, formatDuration, formatShortDate, plural } from "./format.ts";
import {
  legSummary,
  modeWords,
  moreOptionsText,
  stopRowHeight,
  timelineRows,
  type LegSlot,
  type OverviewTodo,
  type StopSlot,
} from "./timeline.ts";
import styles from "./Route.module.css";
import { Separated } from "../../components/Separated.tsx";

export type RouteSelection = { type: "stop" | "leg"; id: string } | null;

/** To-dos a row already says in its own words (the "No Stay" chip, the Leg's status, the gap between Stops). */
const implied = [
  "no-leg:",
  "stop-no-stay:",
  "leg-unselected:",
  "leg-unbooked:",
  "night-gap:",
  "stop-overlap:",
];
const shownTodos = (todos: OverviewTodo[]) => todos.filter((t) => !implied.some((p) => t.key.startsWith(p)));

export function destinationName(overview: Overview, destinationId: string) {
  const d = overview.destinations.find((x) => x.id === destinationId);
  return {
    name: d?.name ?? "?",
    local: d && destinationLocalName(overview, d),
  };
}

/** The display name of a Stop or Home: "Seoul" or "Vienna". */
export function stopName(overview: Overview, stopId: string | null) {
  if (stopId === null) return overview.trip.homeName;
  const stop = overview.stops.find((s) => s.id === stopId);
  return stop ? destinationName(overview, stop.destinationId).name : "?";
}

export type RouteTimelineProps = {
  overview: Overview;
  selected: RouteSelection;
  onSelect: (selection: NonNullable<RouteSelection>) => void;
  /**
   * Re-creates the Leg between two Stops (null is Home) after the user deleted it; the route makes
   * every other Leg itself. Left out when read-only.
   */
  onAddLeg?: (fromStopId: string | null, toStopId: string | null) => void;
  /** Opens the form for a Leg's first Leg Option. Left out when read-only. */
  onAddOption?: (legId: string) => void;
  /** Phone: 56 px rows and no row menus. */
  compact?: boolean;
};

/**
 * The route as a metro line: Home, then each Stop as a station on its own coloured stretch (taller
 * with more nights), the Leg between each pair, and Home again. Gaps and Conflicts show in place.
 */
export function RouteTimeline({
  overview,
  selected,
  onSelect,
  onAddLeg,
  onAddOption,
  compact,
}: RouteTimelineProps) {
  const rows = timelineRows(overview);
  const list = useRef<HTMLOListElement>(null);
  // A selection made elsewhere (the map, a To-do's Fix) brings its row into view.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.closest("li")?.scrollIntoView({ block: "nearest" });
  }, [selected?.id]);
  return (
    <ol ref={list} className={`${styles.timeline} ${compact ? styles.compact : ""}`} aria-label="Route">
      {rows.map((row) => {
        if (row.kind === "home")
          return (
            <li key={`home-${row.end}`} className={styles.tl}>
              <span className={styles.rail}>
                {row.end === "end" && <span className={styles.legLine} data-status="none" aria-hidden />}
                <span className={styles.homeStation} aria-hidden="true">
                  <Icon name="home" filled size={18} />
                </span>
              </span>
              <div className={`${styles.body} ${styles.homeRow}`}>
                <span>Home · {overview.trip.homeName}</span>
                <span className={`${styles.meta} ${styles.mono}`}>{formatDate(row.date)}</span>
              </div>
            </li>
          );
        if (row.kind === "leg")
          return (
            <LegRow
              key={`leg-${row.fromStopId}-${row.toStopId}`}
              overview={overview}
              slot={row}
              selected={selected?.type === "leg" && selected.id === row.leg?.id}
              onSelect={onSelect}
              onAddLeg={onAddLeg}
              onAddOption={onAddOption}
            />
          );
        return (
          <StopRow
            key={row.stop.id}
            overview={overview}
            slot={row}
            selected={selected?.type === "stop" && selected.id === row.stop.id}
            onSelect={onSelect}
          />
        );
      })}
    </ol>
  );
}

function TodoNotes({ todos }: { todos: OverviewTodo[] }) {
  const list = shownTodos(todos);
  if (list.length === 0) return null;
  return (
    <>
      {list.map((t) => (
        <span key={t.key} className={styles.todoNote} data-kind={t.kind}>
          <Icon name={t.kind === "conflict" ? "warning" : "error"} filled size={16} />
          <span>{t.title}</span>
        </span>
      ))}
    </>
  );
}

function StopRow({
  overview,
  slot,
  selected,
  onSelect,
}: {
  overview: Overview;
  slot: StopSlot;
  selected: boolean;
  onSelect: RouteTimelineProps["onSelect"];
}) {
  const { stop, todos } = slot;
  const { name, local } = destinationName(overview, stop.destinationId);
  const stays = stop.stays.filter((s) => s.bookingStatus !== "cancelled");
  const stayConflict = stays.some((s) => todos.some((t) => t.kind === "conflict" && t.link.id === s.id));
  const first = stays[0];
  const chip: { status: BookingStatus; text?: string } = stayConflict
    ? { status: "conflict" }
    : first
      ? { status: first.bookingStatus as BookingStatus }
      : { status: "idea", text: "No Stay" };
  return (
    <li className={styles.tl} style={{ minHeight: stopRowHeight(stop.nights) }}>
      <span className={styles.rail}>
        <span
          className={styles.stopLine}
          style={{ background: lineColourForStop(stop.number).hex }}
          aria-hidden="true"
        />
        <span className={styles.station} aria-hidden="true" />
      </span>
      <div
        className={`${styles.body} ${styles.stopRow} ${styles.selectable}`}
        data-selected={selected || undefined}
      >
        <div className={styles.stopMain}>
          <button
            type="button"
            className={`${styles.rowButton} ${styles.stopTitle}`}
            aria-current={selected || undefined}
            aria-label={`Stop ${stop.number}: ${name}, ${plural(stop.nights, "night")}`}
            onClick={() => onSelect({ type: "stop", id: stop.id })}
          >
            <StopCode stop={stop.number} />
            <span>
              <PlaceName name={name} local={local} />
            </span>
          </button>
          <span className={styles.meta}>
            <Separated
              parts={[
                <span key="dates" className={styles.mono}>
                  {formatShortDate(stop.arriveDate)} → {formatShortDate(stop.departDate)}
                </span>,
                plural(stop.nights, "night"),
              ]}
            />
          </span>
          {first && (
            <span className={styles.stayLine}>
              <Icon name="bed" size={16} />
              <span className={styles.stayName}>
                {first.name}
                {stays.length > 1 && ` +${stays.length - 1}`}
              </span>
            </span>
          )}
          <TodoNotes todos={todos} />
        </div>
        <div className={`${styles.trailing} ${styles.above}`}>
          <StatusChip status={chip.status} size="s">
            {chip.text}
          </StatusChip>
        </div>
      </div>
    </li>
  );
}

function LegRow({
  overview,
  slot,
  selected,
  onSelect,
  onAddLeg,
  onAddOption,
}: {
  overview: Overview;
  slot: LegSlot;
  selected: boolean;
  onSelect: RouteTimelineProps["onSelect"];
  onAddLeg?: RouteTimelineProps["onAddLeg"];
  onAddOption?: RouteTimelineProps["onAddOption"];
}) {
  const { leg, gapNights, todos } = slot;
  const from = stopName(overview, slot.fromStopId);
  const to = stopName(overview, slot.toStopId);
  const conflict = todos.some((t) => t.kind === "conflict");
  const option = leg?.selected;
  const summary = option ? legSummary(option.segments) : null;
  const status = option ? option.bookingStatus : "none";
  const more = leg ? moreOptionsText(leg.optionCount, !!option) : null;
  const empty = leg?.optionCount === 0;
  const modes = leg?.modes ?? [];
  const modesText = modes.length
    ? leg?.modesTentative
      ? `, ideally ${modeWords(modes)}`
      : `, by ${modeWords(modes, "and")}`
    : "";
  const modeIcons = modes.length > 0 && (
    <span className={styles.modes} data-tentative={leg?.modesTentative || undefined}>
      {modes.map((mode, i) => (
        <Fragment key={mode}>
          {leg?.modesTentative && i > 0 && <span className={styles.modeOr}>or</span>}
          <Icon name={transportIcons[mode] ?? "commute"} size={18} />
        </Fragment>
      ))}
    </span>
  );

  let content: ReactNode;
  let trailing: ReactNode = null;
  if (!leg) {
    content = <span className={styles.meta}>No Leg yet</span>;
    trailing = onAddLeg && (
      <Button variant="quiet" icon="add" onClick={() => onAddLeg(slot.fromStopId, slot.toStopId)}>
        Add a Leg
      </Button>
    );
  } else {
    content = (
      <button
        type="button"
        className={`${styles.rowButton} ${styles.legMain}`}
        aria-current={selected || undefined}
        aria-label={`Leg ${from} to ${to}${option ? `: ${option.title}` : empty ? ", no Leg Option yet" : ", no Leg Option chosen"}${modesText}`}
        onClick={() => onSelect({ type: "leg", id: leg.id })}
      >
        {modeIcons}
        {summary ? (
          <>
            <span className={styles.mono}>{summary.times}</span>
            <span className={styles.meta}>{formatDuration(summary.minutes)}</span>
          </>
        ) : (
          <span className={styles.meta}>
            {option ? option.title : empty ? "No Leg Option yet" : "No Leg Option chosen"}
          </span>
        )}
        {more && <span className={styles.meta}>{more}</span>}
      </button>
    );
    trailing = conflict ? (
      <StatusChip status="conflict" size="s" />
    ) : empty && onAddOption ? (
      <Button variant="quiet" icon="add" onClick={() => onAddOption(leg.id)}>
        Add a Leg Option
      </Button>
    ) : option ? (
      <StatusChip status={option.bookingStatus as BookingStatus} size="s" />
    ) : (
      <StatusChip status="idea" size="s">
        Choose
      </StatusChip>
    );
  }

  return (
    <li className={styles.tl}>
      <span className={styles.rail}>
        <span
          className={styles.legLine}
          data-status={status}
          data-conflict={conflict || undefined}
          aria-hidden="true"
        />
      </span>
      <div
        className={`${styles.body} ${styles.legRow} ${leg ? styles.selectable : ""}`}
        data-selected={selected || undefined}
      >
        <div className={styles.legMain}>
          {content}
          {gapNights > 0 && (
            <span className={styles.gapNote}>
              <Icon name="bedtime_off" size={16} />
              {plural(gapNights, "night")} without a Stop
            </span>
          )}
          {gapNights < 0 && (
            <span className={styles.gapNote}>
              <Icon name="warning" filled size={16} />
              The Stops overlap by {plural(-gapNights, "night")}
            </span>
          )}
          <TodoNotes todos={todos} />
        </div>
        {trailing && <div className={`${styles.trailing} ${styles.above}`}>{trailing}</div>}
      </div>
    </li>
  );
}
