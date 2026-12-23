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
  rideEnds,
  ridesOfTodo,
  segmentsOfRide,
  stopoverText,
  stopRowHeight,
  timelineRows,
  type LegSlot,
  type LegSummary,
  type OverviewLeg,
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
 * with more nights), the Leg between each pair, with its Stopovers as small square stations between
 * its rides, and Home again. Gaps and Conflicts show in place.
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
        if (row.kind === "leg" && row.leg?.stopovers.length)
          return (
            <RideRows
              key={`leg-${row.fromStopId}-${row.toStopId}`}
              overview={overview}
              slot={row}
              leg={row.leg}
              selected={selected?.type === "leg" && selected.id === row.leg.id}
              onSelect={onSelect}
            />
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
        {leg && <ModeIcons modes={leg.modes} tentative={leg.modesTentative} />}
        {summary ? (
          <Times summary={summary} />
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
          <GapNote nights={gapNights} />
          <TodoNotes todos={todos} />
        </div>
        {trailing && <div className={`${styles.trailing} ${styles.above}`}>{trailing}</div>}
      </div>
    </li>
  );
}

function ModeIcons({ modes, tentative }: { modes: OverviewLeg["modes"]; tentative: boolean }) {
  if (modes.length === 0) return null;
  return (
    <span className={styles.modes} data-tentative={tentative || undefined}>
      {modes.map((mode, i) => (
        <Fragment key={mode}>
          {tentative && i > 0 && <span className={styles.modeOr}>or</span>}
          <Icon name={transportIcons[mode] ?? "commute"} size={18} />
        </Fragment>
      ))}
    </span>
  );
}

function Times({ summary }: { summary: LegSummary }) {
  return (
    <>
      <span className={styles.mono}>{summary.times}</span>
      <span className={styles.meta}>{formatDuration(summary.minutes)}</span>
    </>
  );
}

/** Nights between two Stops that no Stop has, or that both have. */
function GapNote({ nights }: { nights: number }) {
  if (nights === 0) return null;
  return (
    <span className={styles.gapNote}>
      <Icon name={nights > 0 ? "bedtime_off" : "warning"} filled={nights < 0} size={16} />
      {nights > 0
        ? `${plural(nights, "night")} without a Stop`
        : `The Stops overlap by ${plural(-nights, "night")}`}
    </span>
  );
}

/**
 * A Leg with Stopovers: a row for each ride, and between them each Stopover as a small square
 * station. All of them select the Leg.
 */
function RideRows({
  overview,
  slot,
  leg,
  selected,
  onSelect,
}: {
  overview: Overview;
  slot: LegSlot;
  leg: OverviewLeg;
  selected: boolean;
  onSelect: RouteTimelineProps["onSelect"];
}) {
  const ends = [stopName(overview, slot.fromStopId), stopName(overview, slot.toStopId)] as const;
  const select = () => onSelect({ type: "leg", id: leg.id });
  const line = (status: string, conflict = false) => (
    <span
      className={styles.legLine}
      data-status={status}
      data-conflict={conflict || undefined}
      aria-hidden="true"
    />
  );
  return leg.rides.map((ride, i) => {
    const stopover = leg.stopovers[i];
    const [from, to] = rideEnds(leg, ride, ends);
    const summary = legSummary(segmentsOfRide(leg, ride));
    const todos = slot.todos.filter((t) => ridesOfTodo(leg, t).includes(ride));
    const conflict = todos.some((t) => t.kind === "conflict");
    const status = ride.bookingStatus ?? "none";
    // One ticket for both rides that doesn't say when it passes the Stopover: its times stand once.
    const isMore = !summary && ride.shared && i > 0 && leg.rides[i - 1]!.optionId === ride.optionId;
    const text = ride.title ? (isMore ? `Same Leg Option: ${ride.title}` : ride.title) : "How to travel?";
    const modes = ride.modes.length
      ? ride.modesTentative
        ? `, ideally ${modeWords(ride.modes)}`
        : `, by ${modeWords(ride.modes, "and")}`
      : "";
    return (
      <Fragment key={ride.from ?? "start"}>
        <li className={styles.tl}>
          <span className={styles.rail}>{line(status, conflict)}</span>
          <div
            className={`${styles.body} ${styles.legRow} ${styles.selectable}`}
            data-selected={selected || undefined}
          >
            <div className={styles.legMain}>
              <button
                type="button"
                className={`${styles.rowButton} ${styles.legMain}`}
                aria-current={selected || undefined}
                aria-label={`Ride ${from} to ${to}: ${ride.title ?? "not chosen yet"}${modes}`}
                onClick={select}
              >
                <ModeIcons modes={ride.modes} tentative={ride.modesTentative} />
                {summary ? <Times summary={summary} /> : <span className={styles.meta}>{text}</span>}
              </button>
              {i === 0 && <GapNote nights={slot.gapNights} />}
              {/* One about several rides stands with the first of them. */}
              <TodoNotes todos={todos.filter((t) => ridesOfTodo(leg, t)[0] === ride)} />
            </div>
            <div className={`${styles.trailing} ${styles.above}`}>
              {conflict ? (
                <StatusChip status="conflict" size="s" />
              ) : ride.bookingStatus ? (
                <StatusChip status={ride.bookingStatus as BookingStatus} size="s" />
              ) : (
                <StatusChip status="idea" size="s">
                  Choose
                </StatusChip>
              )}
            </div>
          </div>
        </li>
        {stopover && (
          <li className={styles.tl}>
            <span className={styles.rail}>
              <span className={styles.stopoverIn}>{line(status)}</span>
              <span className={styles.stopoverOut}>{line(leg.rides[i + 1]?.bookingStatus ?? "none")}</span>
              <span className={styles.stopoverStation} aria-hidden="true" />
            </span>
            <div
              className={`${styles.body} ${styles.stopoverRow} ${styles.selectable}`}
              data-selected={selected || undefined}
            >
              <button
                type="button"
                className={`${styles.rowButton} ${styles.stopoverName}`}
                aria-label={`Stopover ${stopover.name}, ${stopoverText(stopover.visits.length).join(", ")}`}
                onClick={select}
              >
                {stopover.name}
              </button>
              <span className={styles.meta}>
                <Separated
                  parts={[
                    "Stopover",
                    <span key="date" className={styles.mono}>
                      {formatDate(stopover.date)}
                    </span>,
                    ...stopoverText(stopover.visits.length),
                  ]}
                />
              </span>
            </div>
          </li>
        )}
      </Fragment>
    );
  });
}
