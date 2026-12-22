import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, IconButton, LabelTab, StopCode } from "../../components/index.ts";
import type { Overview } from "../../data/trip.ts";
import type { TripDay } from "../day/context.ts";
import { dropDateAt } from "../day/dropDate.ts";
import { shortDate, weekdayOf } from "../day/plan.ts";
import { plural } from "../route/format.ts";
import { destinationOf } from "../TripFrame.tsx";
import styles from "./Stop.module.css";

/**
 * The scope of a Stop: All of it, or one of its days with its Visit count (Travel Days and today
 * marked), and the way to the previous and next Stop. A Visit dragged onto a day moves there. For
 * days at Home, outside every Stop, it has just those days.
 */
export function ScopeRow({
  overview,
  stop,
  days,
  today,
  day,
  open,
  onScope,
  onStop,
  dragging,
  children,
}: {
  overview: Overview;
  /** Left out for days at Home. */
  stop?: Overview["stops"][number];
  days: readonly TripDay[];
  today: string;
  /** The day shown; undefined is All. */
  day: string | undefined;
  /** How many Ideas have no day yet; undefined while they load. */
  open?: number;
  onScope: (day: string | undefined) => void;
  onStop: (stopId: string) => void;
  /** A Visit is being dragged: the days show they take it. */
  dragging?: boolean;
  /** At the end of the row, such as the phone's map switch. */
  children?: ReactNode;
}) {
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: PointerEvent) => setHover(dropDateAt({ x: event.clientX, y: event.clientY }));
    document.addEventListener("pointermove", onMove);
    return () => {
      document.removeEventListener("pointermove", onMove);
      setHover(null);
    };
  }, [dragging]);

  // Keeps the scope shown in view in a long Stop, scrolling only the row, never the page.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const row = list.current;
    const current = row?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
    if (!row || !current) return;
    const left = current.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + current.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = left - (row.clientWidth - current.offsetWidth) / 2;
  }, [day]);

  const { stops } = overview;
  const index = stop ? stops.indexOf(stop) : -1;
  // Outside every Stop (at Home, or a gap in the route) the row leads to the Stops around the day.
  const date = days[0]?.date ?? "";
  const previous = stop ? stops[index - 1] : stops.findLast((s) => s.departDate < date);
  const next = stop ? stops[index + 1] : stops.find((s) => s.arriveDate > date);
  const nameOf = (s: Overview["stops"][number]) => destinationOf(overview, s.destinationId)?.name ?? "";
  const name = stop ? nameOf(stop) : previous && next ? "Between Stops" : overview.trip.homeName;

  return (
    <nav aria-label={`Scope of ${name}`} className={styles.scopeRow}>
      <IconButton
        icon="chevron_left"
        label={previous ? `Previous Stop: ${nameOf(previous)}` : "Previous Stop"}
        disabledReason={previous ? undefined : "This is the first Stop"}
        onClick={() => previous && onStop(previous.id)}
      />
      <span className={styles.scopeName}>
        {stop && <StopCode stop={stop.number} label={name} />}
        <b>{name}</b>
      </span>
      <ol ref={list} className={styles.scopes}>
        {stop && (
          <li>
            <button
              type="button"
              className={styles.scope}
              aria-current={day === undefined ? "true" : undefined}
              aria-label={`All of ${name}${open === undefined ? "" : `, ${open} open`}`}
              onClick={() => onScope(undefined)}
            >
              <span className={styles.scopeTop}>All</span>
              <span className={styles.scopeCount}>{open === undefined ? "Ideas" : `${open}\u00a0open`}</span>
            </button>
          </li>
        )}
        {days.map((d) => {
          const isToday = d.date === today;
          const visits = d.visits ? plural(d.visits, "Visit") : "No Visits";
          const label = [
            `Day ${d.dayNumber} · ${shortDate(d.date)}`,
            d.isTravelDay && "Travel Day",
            isToday && "today",
            visits,
          ];
          return (
            <li key={d.date}>
              <button
                type="button"
                className={styles.scope}
                data-drop-date={d.date}
                data-dragging={dragging || undefined}
                data-hover={hover === d.date || undefined}
                aria-current={d.date === day ? "date" : undefined}
                aria-label={label.filter(Boolean).join(", ")}
                onClick={() => onScope(d.date)}
              >
                <span className={styles.scopeTop}>
                  {isToday && <LabelTab variant="now">Now</LabelTab>}
                  {weekdayOf(d.date)} {+d.date.slice(8, 10)}
                  {d.isTravelDay && <Icon name="train" size={16} />}
                </span>
                <span className={styles.scopeCount}>{visits}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {children}
      <IconButton
        icon="chevron_right"
        label={next ? `Next Stop: ${nameOf(next)}` : "Next Stop"}
        disabledReason={next ? undefined : "This is the last Stop"}
        onClick={() => next && onStop(next.id)}
      />
    </nav>
  );
}
