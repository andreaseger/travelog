import { useEffect, useState } from "react";
import { Icon, IconButton, LabelTab, StopCode } from "../../components/index.ts";
import type { DayContext } from "./context.ts";
import { weekdayOf } from "./plan.ts";
import styles from "./day.module.css";

/** The day a viewport point is over, when it is a day in a strip or pager. */
export function dropDateAt(point: { x: number; y: number }): string | null {
  for (const element of document.elementsFromPoint(point.x, point.y)) {
    const target = element.closest<HTMLElement>("[data-drop-date],[data-date]");
    if (target) return target.dataset.dropDate ?? target.dataset.date ?? null;
  }
  return null;
}

/**
 * The desktop sub bar of the Day Plans: every Day of the current Stop (Travel Days marked,
 * today marked Now) with the previous and next Stop. A Visit dragged onto a day moves there.
 */
export function DayStrip({
  ctx,
  onPick,
  dragging,
}: {
  ctx: DayContext;
  onPick: (date: string) => void;
  /** A row is being dragged: the days show they take drops. */
  dragging?: boolean;
}) {
  const { overview, stop, destination } = ctx;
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

  const index = stop ? overview.stops.indexOf(stop) : -1;
  // On a day at Home the strip leads to the first Stop (before the Trip) or back to the last one.
  const beforeStops = !stop && ctx.date < (overview.stops[0]?.arriveDate ?? "");
  const previous = stop ? overview.stops[index - 1] : beforeStops ? undefined : overview.stops.at(-1);
  const next = stop ? overview.stops[index + 1] : beforeStops ? overview.stops[0] : undefined;
  const first = ctx.stopDays[0];
  const last = ctx.stopDays.at(-1);
  const nameOf = (destinationId: string) =>
    overview.destinations.find((d) => d.id === destinationId)?.name ?? "";

  return (
    <nav className={styles.strip} aria-label="Days">
      <IconButton
        icon="chevron_left"
        label={previous ? `Previous Stop: ${nameOf(previous.destinationId)}` : "Previous Stop"}
        disabledReason={previous ? undefined : "This is the first Stop"}
        onClick={() => previous && onPick(previous.arriveDate)}
      />
      <span className={styles.stripStop}>
        {stop && <StopCode stop={stop.number} label={destination?.name} />}
        <b>{destination?.name ?? overview.trip.homeName}</b>
        {first && last && (
          <span className={styles.muted}>
            {first === last ? `Day ${first.dayNumber}` : `Days ${first.dayNumber}–${last.dayNumber}`}
          </span>
        )}
      </span>
      <ol className={styles.stripDays}>
        {ctx.stopDays.map((d) => (
          <li key={d.date}>
            <button
              type="button"
              className={styles.stripDay}
              data-drop-date={d.date}
              data-dragging={dragging || undefined}
              data-hover={hover === d.date || undefined}
              aria-current={d.date === ctx.date ? "date" : undefined}
              aria-label={`${ctx.dayName(d.date)}${d.isTravelDay ? ", Travel Day" : ""}${d.date === ctx.today ? ", today" : ""}`}
              onClick={() => onPick(d.date)}
            >
              <span className={styles.stripDayTop}>
                {d.date === ctx.today ? (
                  <LabelTab variant="now">Now</LabelTab>
                ) : (
                  <span className={styles.mono}>{weekdayOf(d.date)}</span>
                )}
                {d.isTravelDay && <Icon name="train" size={16} label="Travel Day" />}
              </span>
              <span className={styles.stripDayNumber}>
                <span className={styles.mono}>{+d.date.slice(8, 10)}</span> · Day {d.dayNumber}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <IconButton
        icon="chevron_right"
        label={next ? `Next Stop: ${nameOf(next.destinationId)}` : "Next Stop"}
        disabledReason={next ? undefined : "This is the last Stop"}
        onClick={() => next && onPick(next.arriveDate)}
      />
    </nav>
  );
}
