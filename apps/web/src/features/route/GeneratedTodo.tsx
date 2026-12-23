import { useNavigate } from "@tanstack/react-router";
import { SEGMENT_MODE_LABEL, weekdayDate } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "../../components/Button.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useTripFixes, type TripFixes } from "../../data/fixes.ts";
import type { LegOption, SegmentMode } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { transportIcons } from "../../design/tokens.ts";
import { dayLink } from "../stop/links.ts";
import { legFix, stayFix, type StopFix } from "./fixes.ts";
import { stopName } from "./RouteTimeline.tsx";
import type { RouteSearch } from "./RouteView.tsx";
import { rideEnds, ridesOfTodo, todoOwner, type OverviewTodo } from "./timeline.ts";
import styles from "./Todos.module.css";

/** Shows a part of the Route: a Stop, a Leg, a Stay's form, the Trip's dates. */
export type OpenRoute = (search: Omit<RouteSearch, "tab">) => void;

type RowProps = {
  tripId: string;
  overview: Overview;
  todo: OverviewTodo;
  onOpen: OpenRoute;
  /** In the details of what it is about, where "Open" leads nowhere new. */
  here?: boolean;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A To-do the route generates, with what puts it right: the likely fix first, then the others. */
export function GeneratedTodo(props: RowProps) {
  const { todo } = props;
  const conflict = todo.kind === "conflict";
  return (
    <li className={styles.row}>
      <span className={styles.icon} data-kind={todo.kind}>
        <Icon
          name={conflict ? "warning" : "error"}
          filled
          size={20}
          label={conflict ? "Conflict" : "Still to arrange"}
        />
      </span>
      <div className={styles.text}>
        <span>{todo.title}</span>
        {todo.conflict ? <DayFixes {...props} conflict={todo.conflict} /> : <RouteFixes {...props} />}
      </div>
    </li>
  );
}

/** A row's button; the quiet ones line up with its text. */
function Action(props: ButtonProps) {
  return <Button {...props} className={props.variant === "quiet" ? styles.quiet : styles.action} />;
}

function Actions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}

/** What can be done about a To-do on the route itself, by its kind (the start of its key). */
function RouteFixes({ tripId, overview, todo, onOpen, here }: RowProps) {
  const fixes = useTripFixes(tripId);
  const navigate = useNavigate();
  const [rule] = todo.key.split(":");
  const { id } = todo.link;
  const owner = todoOwner(overview, todo);
  const leg = owner?.type === "leg" ? overview.legs.find((l) => l.id === owner.id) : undefined;
  const about = todo.ride ?? { from: null, to: null };
  const route =
    leg &&
    rideEnds(leg, about, [stopName(overview, leg.fromStopId), stopName(overview, leg.toStopId)]).join(" → ");
  const [ride] = leg ? ridesOfTodo(leg, todo) : [];

  const open = owner && !here && (
    <Action
      variant="quiet"
      onClick={() => onOpen(owner.type === "stop" ? { stop: owner.id } : { leg: owner.id })}
    >
      Open
    </Action>
  );
  const allDetails = leg && (
    <Action
      onClick={() => void navigate({ to: "/trips/$tripId/legs/$legId", params: { tripId, legId: leg.id } })}
    >
      Change the Leg
    </Action>
  );

  switch (rule) {
    case "stay-dates": {
      const booked =
        overview.stops.flatMap((s) => s.stays).find((s) => s.id === id)?.bookingStatus === "booked";
      const change = owner && (
        <Action
          key="stay"
          variant={booked ? "quiet" : "secondary"}
          onClick={() => onOpen({ stop: owner.id, stay: id })}
        >
          Change the Stay's dates
        </Action>
      );
      const fix = stayFix(overview, id);
      return <StopFixes fix={fix} todo={todo} fixes={fixes} likely={booked} other={change} />;
    }
    case "leg-date": {
      const fix = legFix(overview, id);
      const other = fix ? (
        open
      ) : (
        <>
          <Action onClick={() => onOpen({ dates: true })}>Change the Trip's dates</Action>
          {open}
        </>
      );
      return <StopFixes fix={fix} todo={todo} fixes={fixes} likely other={other} />;
    }
    case "leg-off-route":
    case "segment-overlap":
      return (
        <Actions>
          {allDetails}
          {open}
        </Actions>
      );
    case "leg-unselected":
      // With Leg Options to choose between, that is done in the Leg's details.
      if (!leg || ride?.modes.length) return <Actions>{open}</Actions>;
      return (
        <fieldset className={styles.modes} aria-label={`How to travel ${route}`}>
          {(Object.keys(SEGMENT_MODE_LABEL) as SegmentMode[]).map((mode) => (
            <Action
              key={mode}
              icon={transportIcons[mode]}
              busy={fixes.busy(`mode:${leg.id}:${mode}`)}
              onClick={() => fixes.travelBy(leg.id, mode, route!, todo.ride)}
            >
              {SEGMENT_MODE_LABEL[mode]}
            </Action>
          ))}
        </fieldset>
      );
    case "leg-unbooked": {
      const option = ride?.optionId
        ? { id: ride.optionId, bookingStatus: ride.bookingStatus as LegOption["bookingStatus"] }
        : null;
      return (
        <Actions>
          {open}
          {option && !here && (
            <Action
              variant="quiet"
              busy={fixes.busy(`status:${option.id}`)}
              onClick={() => fixes.noBooking(option, route!)}
            >
              No booking needed
            </Action>
          )}
        </Actions>
      );
    }
    case "no-leg": {
      const [, from, to] = todo.key.split(":").map((end) => (end === "home" ? null : end));
      const name = `${stopName(overview, from!)} → ${stopName(overview, to!)}`;
      return (
        <Actions>
          <Action
            icon="add"
            busy={fixes.busy(todo.key)}
            onClick={() => fixes.addLeg(todo.key, from!, to!, name)}
          >
            Add the Leg
          </Action>
        </Actions>
      );
    }
    case "stop-no-stay":
    case "stay-gap":
      return (
        <Actions>
          <Action variant="quiet" icon="add" onClick={() => onOpen({ stop: id, stay: "new" })}>
            Add a Stay
          </Action>
          {open}
        </Actions>
      );
    case "night-gap": {
      const date = todo.key.slice("night-gap:".length);
      const position = overview.stops.filter((s) => s.arriveDate <= date).length;
      return (
        <Actions>
          {open}
          <Action variant="quiet" icon="add" onClick={() => onOpen({ add: position })}>
            Add a Stop
          </Action>
        </Actions>
      );
    }
    default:
      return <Actions>{open}</Actions>;
  }
}

/** Dates for Stops that follow a booking, saying what else moves, or why it can't be done. */
function StopFixes({
  fix,
  todo,
  fixes,
  likely,
  other,
}: {
  fix: StopFix | null;
  todo: OverviewTodo;
  fixes: TripFixes;
  likely: boolean;
  other: ReactNode;
}) {
  const move = fix && !fix.refused && (
    <Action
      variant={likely ? "secondary" : "quiet"}
      busy={fixes.busy(todo.key)}
      onClick={() => fixes.setStopDates(todo.key, fix.dates, fix.done)}
    >
      {fix.label}
    </Action>
  );
  return (
    <>
      {fix?.effect && (
        <span className={styles.sub}>
          {fix.label}: {fix.effect}.
        </span>
      )}
      {fix?.refused && (
        <span className={styles.sub}>
          {fix.label}? Not possible: {fix.refused}.
        </span>
      )}
      <Actions>
        {likely && move}
        {other}
        {!likely && move}
      </Actions>
    </>
  );
}

/** Day Plan entries that don't fit their day: all of them in one go, or one by one. */
function DayFixes({
  tripId,
  overview,
  todo,
  conflict,
}: RowProps & { conflict: NonNullable<OverviewTodo["conflict"]> }) {
  const fixes = useTripFixes(tripId);
  const navigate = useNavigate();
  const [each, setEach] = useState(false);
  const { date, entries, area, moveTo, dayTrip } = conflict;
  const nameOf = (id: string | null) => overview.destinations.find((d) => d.id === id)?.name ?? "";
  const ids = entries.map((e) => e.id);
  const visits = entries.filter((e) => e.kind === "visit").length;
  const notes = entries.length - visits;
  const things = [visits > 0 && plural(visits, "Visit"), notes > 0 && plural(notes, "note")]
    .filter(Boolean)
    .join(" and ");
  const day = weekdayDate(date);
  const inTrip = overview.days.some((d) => d.date === date);

  /** "2 Visits taken off Wed 26 March. They stay as Ideas." */
  const offText = (what: string, some: typeof entries) => {
    const ideas = some.filter((e) => e.kind === "visit").length;
    const stay = ideas > 1 ? " The Visits stay as Ideas." : ideas === 1 ? " It stays as an Idea." : "";
    return `${what} taken off ${day}.${stay}`;
  };

  const from = nameOf(dayTrip?.fromDestinationId ?? null);
  const markDayTrip = dayTrip && (
    <Action
      key="dayTrip"
      variant={dayTrip.likely ? "secondary" : "quiet"}
      busy={fixes.busy(`${todo.key}:dayTrip`)}
      onClick={() =>
        fixes.acceptDayTrip(
          `${todo.key}:dayTrip`,
          entries.filter((e) => e.kind === "visit").map((e) => e.id),
          dayTrip.fromDestinationId,
          `Marked as a day trip from ${from}. The ${visits === 1 ? "Visit stays" : "Visits stay"} on ${day}.`,
        )
      }
    >
      It's a day trip from {from}
    </Action>
  );
  const takeOff = (
    <Action
      key="off"
      variant={dayTrip?.likely ? "quiet" : "secondary"}
      busy={fixes.busy(todo.key)}
      onClick={() =>
        fixes.takeOff(todo.key, ids, offText(entries.length === 1 ? entries[0]!.name : things, entries))
      }
    >
      {entries.length === 1 ? "Take it off this day" : `Take all ${entries.length} off this day`}
    </Action>
  );
  const move = moveTo && (
    <Action
      key="move"
      variant="quiet"
      busy={fixes.busy(`${todo.key}:move`)}
      onClick={() =>
        fixes.moveTo(`${todo.key}:move`, ids, moveTo.date, `${things} moved to ${weekdayDate(moveTo.date)}.`)
      }
    >
      Move to {stopName(overview, moveTo.stopId)}, {weekdayDate(moveTo.date)}
    </Action>
  );

  const moveOne = (entry: (typeof entries)[number]) => (to: string) =>
    fixes.moveTo(`move:${entry.id}`, [entry.id], to, `${entry.name} moved to ${weekdayDate(to)}.`);

  const names = entries.map((e) => e.name);
  return (
    <>
      {entries.length > 1 && !each && (
        <span className={styles.sub}>
          {names.slice(0, 4).join(", ")}
          {names.length > 4 && ` and ${names.length - 4} more`}
        </span>
      )}
      {!dayTrip?.likely && (
        <span className={styles.sub}>
          {[
            visits > 0 && "Visits you take off stay as Ideas.",
            notes > 0 && "Notes you take off are deleted.",
          ]
            .filter(Boolean)
            .join(" ")}
        </span>
      )}
      <Actions>
        {dayTrip?.likely ? [markDayTrip, move, takeOff] : [takeOff, move, markDayTrip]}
        {entries.length > 1 ? (
          <Action variant="quiet" aria-expanded={each} onClick={() => setEach(!each)}>
            {each ? "Hide" : "One by one"}
          </Action>
        ) : (
          <MoveSelect overview={overview} entry={entries[0]!} date={date} onMove={moveOne(entries[0]!)} />
        )}
        {inTrip && (
          <Action variant="quiet" onClick={() => void navigate(dayLink(tripId, overview, date))}>
            Open the day
          </Action>
        )}
      </Actions>
      {each && (
        <ul className={styles.entries} aria-label={`${things} on ${day}`}>
          {entries.map((entry) => (
            <li key={entry.id} className={styles.entry}>
              <span className={styles.entryName}>
                {entry.name}
                {!area && entry.area && entry.area !== entry.name && (
                  <span className={styles.sub}> {entry.area}</span>
                )}
              </span>
              <span className={styles.entryActions}>
                <MoveSelect overview={overview} entry={entry} date={date} onMove={moveOne(entry)} />
                <Action
                  variant="quiet"
                  aria-label={`Take ${entry.name} off`}
                  busy={fixes.busy(entry.id)}
                  onClick={() => fixes.takeOff(entry.id, [entry.id], offText(entry.name, [entry]))}
                >
                  Take off
                </Action>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The days a Visit can go to: those of the Stops near it. A note can go to any. */
function MoveSelect({
  overview,
  entry,
  date,
  onMove,
}: {
  overview: Overview;
  entry: { name: string; kind: string; stopIds: readonly string[] };
  date: string;
  onMove: (date: string) => void;
}) {
  const days = overview.days.filter(
    (d) => d.date !== date && (entry.kind === "note" || d.stopIds.some((id) => entry.stopIds.includes(id))),
  );
  if (days.length === 0) return null;
  return (
    <select
      className={styles.move}
      aria-label={`Move ${entry.name} to`}
      value=""
      onChange={(event) => event.target.value && onMove(event.target.value)}
    >
      <option value="">Move to…</option>
      {days.map((d) => (
        <option key={d.date} value={d.date}>
          {weekdayDate(d.date)}
        </option>
      ))}
    </select>
  );
}
