import { Fragment, useEffect, useRef, type ReactNode } from "react";
import {
  Icon,
  IconButton,
  PlaceName,
  separated,
  StatusMark,
  type BookingStatus,
} from "../../components/index.ts";
import { stopTone, transportIcons } from "../../design/tokens.ts";
import { NightBlock } from "../../layouts/NightBar.tsx";
import { stopNights } from "../../layouts/nights.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationLocalName } from "../localName.ts";
import { Thumb } from "../pictures/Picture.tsx";
import { todayIso } from "../TripFrame.tsx";
import { formatDate, formatDateRange, formatDuration, plural } from "./format.ts";
import {
  legSummary,
  byModes,
  modeWords,
  moreOptionsText,
  rideEnds,
  ridesOfTodo,
  clockText,
  legClock,
  segmentsOfRide,
  shortConflict,
  stopoverText,
  timelineRows,
  type LegSlot,
  type OverviewLeg,
  type OverviewTodo,
  type StopSlot,
} from "./timeline.ts";
import styles from "./RouteTimeline.module.css";

export type RouteSelection = { type: "stop" | "leg"; id: string } | null;

/** To-dos a row already says in its own words ("No Stay", the Leg's status, the gap between Stops). */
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
};

/**
 * The route from top to bottom: Home, then each Stop with its nights as blocks and its Stay, the Leg
 * between each pair, with its Stopovers between its rides, and Home again. What is missing and
 * Conflicts show in place.
 */
export function RouteTimeline({ overview, selected, onSelect, onAddLeg, onAddOption }: RouteTimelineProps) {
  const rows = timelineRows(overview);
  const today = todayIso(overview);
  const list = useRef<HTMLOListElement>(null);
  // A selection made elsewhere (the map, a To-do's Fix) brings its row into view.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.closest("li")?.scrollIntoView({ block: "nearest" });
  }, [selected?.id]);
  return (
    <ol ref={list} className={styles.timeline} aria-label="Route">
      {rows.map((row) => {
        if (row.kind === "home")
          return (
            <li key={`home-${row.end}`} className={`${styles.row} ${styles.home}`}>
              <Icon name="home" size={20} />
              <strong>Home · {overview.trip.homeName}</strong>
              <span className={styles.meta}>{formatDate(row.date)}</span>
            </li>
          );
        if (row.kind === "leg" && row.leg?.stopovers.length)
          return (
            <RideRows
              key={`leg-${row.fromStopId}-${row.toStopId}`}
              overview={overview}
              today={today}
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
              today={today}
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
            today={today}
            slot={row}
            selected={selected?.type === "stop" && selected.id === row.stop.id}
            onSelect={onSelect}
          />
        );
      })}
    </ol>
  );
}

/** What is wrong or missing, in words: a Conflict in red, a gap muted. */
function TodoNotes({ overview, todos }: { overview: Overview; todos: OverviewTodo[] }) {
  return shownTodos(todos).map((t) => (
    <span key={t.key} className={styles.note} data-kind={t.kind}>
      {t.kind === "conflict" ? shortConflict(overview, t) : t.title}
    </span>
  ));
}

/** The nights of a Stop, 10 px each while they fit. */
export function Nights({
  stop,
  today,
}: {
  stop: Parameters<typeof stopNights>[0] & { nights: number };
  today: string;
}) {
  const nights = stopNights(stop, today);
  return (
    <span className={styles.nightLine}>
      <span className={styles.nights} aria-hidden="true">
        {nights.map((night) => (
          <NightBlock key={night.date} {...night} />
        ))}
      </span>
      <span className={styles.nightCount} data-tip={plural(stop.nights, "night")}>
        {stop.nights}
        <Icon name="bedtime" size={18} label={stop.nights === 1 ? "night" : "nights"} />
      </span>
    </span>
  );
}

function StopRow({
  overview,
  today,
  slot,
  selected,
  onSelect,
}: {
  overview: Overview;
  today: string;
  slot: StopSlot;
  selected: boolean;
  onSelect: RouteTimelineProps["onSelect"];
}) {
  const { stop, todos } = slot;
  const { name, local } = destinationName(overview, stop.destinationId);
  const picture = overview.destinations.find((d) => d.id === stop.destinationId)?.picture;
  const stays = stop.stays.filter((s) => s.bookingStatus !== "cancelled");
  const stayConflict = todos.find((t) => t.kind === "conflict" && stays.some((s) => s.id === t.link.id));
  const first = stays.find((s) => s.id === stayConflict?.link.id) ?? stays[0];
  return (
    <li
      className={`${styles.row} ${styles.stop}`}
      data-stop={stopTone(stop.number)}
      data-selected={selected || undefined}
    >
      <span className={styles.number} aria-hidden="true">
        {stop.number}
      </span>
      <Thumb picture={picture} />
      <div className={styles.lines}>
        <div className={styles.titleLine}>
          <button
            type="button"
            className={`${styles.rowButton} ${styles.name}`}
            aria-current={selected || undefined}
            aria-label={`Stop ${stop.number}: ${name}, ${plural(stop.nights, "night")}`}
            onClick={() => onSelect({ type: "stop", id: stop.id })}
          >
            <PlaceName name={name} local={local} />
          </button>
          <span className={styles.meta}>{formatDateRange(stop.arriveDate, stop.departDate)}</span>
        </div>
        <Nights stop={stop} today={today} />
        <div className={styles.stay}>
          {first ? (
            <>
              <span className={styles.stayName}>
                {first.name}
                {stays.length > 1 && <span className={styles.muted}> +{stays.length - 1}</span>}
              </span>
              <span className={styles.mark}>
                <StatusMark
                  status={stayConflict ? "conflict" : (first.bookingStatus as BookingStatus)}
                  past={first.checkOutDate <= today}
                />
              </span>
            </>
          ) : (
            <span className={styles.muted}>No Stay</span>
          )}
        </div>
        <TodoNotes overview={overview} todos={todos} />
      </div>
    </li>
  );
}

function LegRow({
  overview,
  today,
  slot,
  selected,
  onSelect,
  onAddLeg,
  onAddOption,
}: {
  overview: Overview;
  today: string;
  slot: LegSlot;
  selected: boolean;
  onSelect: RouteTimelineProps["onSelect"];
  onAddLeg?: RouteTimelineProps["onAddLeg"];
  onAddOption?: RouteTimelineProps["onAddOption"];
}) {
  const { leg, gapNights, todos } = slot;
  const from = stopName(overview, slot.fromStopId);
  const to = stopName(overview, slot.toStopId);
  const notes = <Notes overview={overview} nights={gapNights} todos={todos} />;
  if (!leg)
    return (
      <li className={`${styles.row} ${styles.leg}`}>
        <span />
        <div className={styles.legText}>
          <span className={styles.muted}>No Leg yet</span>
        </div>
        {onAddLeg && (
          <span className={styles.action}>
            <IconButton
              icon="add"
              label="Add a Leg"
              onClick={() => onAddLeg(slot.fromStopId, slot.toStopId)}
            />
          </span>
        )}
        {notes}
      </li>
    );

  const option = leg.selected;
  const summary = option ? legSummary(option.segments) : null;
  const more = moreOptionsText(leg.optionCount, !!option);
  const empty = leg.optionCount === 0;
  const modesText = byModes(option?.title, leg);
  const conflict = todos.some((t) => t.kind === "conflict");
  const missing = empty ? "No Leg Option yet" : "No Leg Option chosen";
  return (
    <li className={`${styles.row} ${styles.leg}`} data-selected={selected || undefined}>
      <ModeIcons modes={leg.modes} tentative={leg.modesTentative} />
      <button
        type="button"
        className={`${styles.rowButton} ${styles.legText}`}
        aria-current={selected || undefined}
        aria-label={`Leg ${from} to ${to}${option ? `: ${option.title}` : empty ? ", no Leg Option yet" : ", no Leg Option chosen"}${modesText}`}
        onClick={() => onSelect({ type: "leg", id: leg.id })}
      >
        {summary ? (
          <Times text={summary.times} />
        ) : (
          <span className={option ? undefined : styles.muted}>{option ? option.title : missing}</span>
        )}
        <span className={styles.meta}>
          {separated([summary && formatDuration(summary.minutes), clockText(legClock(overview, leg)), more])}
        </span>
      </button>
      {empty && onAddOption && !conflict ? (
        <span className={styles.action}>
          <IconButton icon="add" label="Add a Leg Option" onClick={() => onAddOption(leg.id)} />
        </span>
      ) : (
        <LegMark conflict={conflict} status={option?.bookingStatus} past={isOver(overview, slot, today)} />
      )}
      {notes}
    </li>
  );
}

/** A Leg is behind you once the day you arrive is over. */
function isOver(overview: Overview, slot: LegSlot, today: string) {
  const to = overview.stops.find((s) => s.id === slot.toStopId);
  return (to?.arriveDate ?? overview.trip.endDate) < today;
}

export function LegMark({
  conflict,
  status,
  past,
}: {
  conflict: boolean;
  status: string | null | undefined;
  past: boolean;
}) {
  return (
    <span className={styles.mark}>
      {conflict ? (
        <StatusMark status="conflict" />
      ) : status ? (
        <StatusMark status={status as BookingStatus} past={past} />
      ) : (
        <StatusMark status="idea" tip="Choose how to travel" past={past} />
      )}
    </span>
  );
}

const named = (modes: readonly string[]) => {
  const words = modeWords(modes, "and");
  return words[0]!.toUpperCase() + words.slice(1);
};

/** How it is travelled: the first way of several (its name has them all), or all that are still open, "train or bus". */
export function ModeIcons({ modes, tentative }: { modes: OverviewLeg["modes"]; tentative: boolean }) {
  return (
    <span className={styles.modes}>
      {(tentative ? modes : modes.slice(0, 1)).map((mode, i) => (
        <Fragment key={mode}>
          {tentative && i > 0 && <span className={styles.or}>or</span>}
          <Icon
            name={transportIcons[mode] ?? "commute"}
            filled={mode === "flight"}
            size={20}
            label={named(tentative ? [mode] : modes)}
          />
        </Fragment>
      ))}
    </span>
  );
}

/** "19:25 → 14:15 +1", the later date small and muted. */
export function Times({ text }: { text: string }) {
  const [times, later] = text.split("+");
  return (
    <span className={styles.times}>
      {times}
      {later && <span className={styles.later}>{` +${later}`}</span>}
    </span>
  );
}

/** Under a Leg: nights between two Stops that no Stop has, or that both have, and its To-dos. */
function Notes({ overview, nights, todos }: { overview: Overview; nights: number; todos: OverviewTodo[] }) {
  if (nights === 0 && shownTodos(todos).length === 0) return null;
  return (
    <div className={styles.notes}>
      {nights !== 0 && (
        <span className={styles.note} data-kind={nights < 0 ? "conflict" : "gap"}>
          {nights > 0
            ? `${plural(nights, "night")} without a Stop`
            : `The Stops overlap by ${plural(-nights, "night")}`}
        </span>
      )}
      <TodoNotes overview={overview} todos={todos} />
    </div>
  );
}

/**
 * A Leg with Stopovers: a row for each ride, and between them each Stopover as a small square. All
 * of them select the Leg.
 */
function RideRows({
  overview,
  today,
  slot,
  leg,
  selected,
  onSelect,
}: {
  overview: Overview;
  today: string;
  slot: LegSlot;
  leg: OverviewLeg;
  selected: boolean;
  onSelect: RouteTimelineProps["onSelect"];
}) {
  const ends = [stopName(overview, slot.fromStopId), stopName(overview, slot.toStopId)] as const;
  const select = () => onSelect({ type: "leg", id: leg.id });
  return leg.rides.map((ride, i): ReactNode => {
    const stopover = leg.stopovers[i];
    const [from, to] = rideEnds(leg, ride, ends);
    const summary = legSummary(segmentsOfRide(leg, ride));
    const todos = slot.todos.filter((t) => ridesOfTodo(leg, t).includes(ride));
    // One ticket for both rides that doesn't say when it passes the Stopover: its times stand once.
    const isMore = !summary && ride.shared && i > 0 && leg.rides[i - 1]!.optionId === ride.optionId;
    const text = ride.title ? (isMore ? `Same Leg Option: ${ride.title}` : ride.title) : "How to travel?";
    const modes = byModes(ride.title, ride);
    const planned = stopover && stopover.visits.length > 0;
    return (
      <Fragment key={ride.from ?? "start"}>
        <li
          className={`${styles.row} ${styles.leg}`}
          data-inside={i > 0 || undefined}
          data-selected={selected || undefined}
        >
          <ModeIcons modes={ride.modes} tentative={ride.modesTentative} />
          <button
            type="button"
            className={`${styles.rowButton} ${styles.legText}`}
            aria-current={selected || undefined}
            aria-label={`Ride ${from} to ${to}: ${ride.title ?? "not chosen yet"}${modes}`}
            onClick={select}
          >
            {summary ? (
              <>
                <Times text={summary.times} />
                <span className={styles.meta}>
                  {separated([formatDuration(summary.minutes), clockText(summary.clock)])}
                </span>
              </>
            ) : (
              <span className={ride.title && !isMore ? undefined : styles.muted}>{text}</span>
            )}
          </button>
          <LegMark
            conflict={todos.some((t) => t.kind === "conflict")}
            status={ride.bookingStatus}
            past={isOver(overview, slot, today)}
          />
          {/* One about several rides stands with the first of them. */}
          <Notes
            overview={overview}
            nights={i === 0 ? slot.gapNights : 0}
            todos={todos.filter((t) => ridesOfTodo(leg, t)[0] === ride)}
          />
        </li>
        {stopover && (
          <li className={`${styles.row} ${styles.leg}`} data-inside data-selected={selected || undefined}>
            <span
              className={styles.stopover}
              data-planned={planned || undefined}
              data-past={stopover.date < today || undefined}
              aria-hidden="true"
            />
            <button
              type="button"
              className={`${styles.rowButton} ${styles.legText}`}
              aria-label={`Stopover ${stopover.name}, ${stopoverText(stopover.visits.length).join(", ")}`}
              onClick={select}
            >
              <span>{stopover.name}</span>
              <span className={styles.meta}>{separated(stopoverText(stopover.visits.length))}</span>
            </button>
            <span className={styles.meta}>{formatDate(stopover.date)}</span>
          </li>
        )}
      </Fragment>
    );
  });
}
