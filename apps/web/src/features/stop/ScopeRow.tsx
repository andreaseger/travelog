import type { Outing } from "@travelog/domain/rules";
import { useEffect, useRef, useState } from "react";
import { separated } from "../../components/index.ts";
import type { Overview } from "../../data/trip.ts";
import { ScopeBar } from "../../layouts/NightBar.tsx";
import { stopNights } from "../../layouts/nights.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import type { TripDay } from "../day/context.ts";
import { dropDateAt } from "../day/dropDate.ts";
import { shortDate, weekdayOf } from "../day/plan.ts";
import { outingWords } from "../nearness.ts";
import { plural } from "../route/format.ts";
import { destinationOf } from "../TripFrame.tsx";
import styles from "./Stop.module.css";

/**
 * The scope of a Stop: All of it, or one of its days with what it holds, and the way to the previous
 * and next Stop. A Visit dragged onto a day moves there. For days at Home, outside every Stop, it has
 * just those days. In the top bar on bigger screens, a row under it on the phone.
 */
export function ScopeRow({
  overview,
  stop,
  days,
  today,
  day,
  open,
  outings,
  onScope,
  onStop,
  dragging,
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
  /** Day trips and Stopovers by date, which name their day. */
  outings?: ReadonlyMap<string, readonly Pick<Outing, "kind" | "area">[]>;
  onScope: (day: string | undefined) => void;
  onStop: (stopId: string) => void;
  /** A Visit is being dragged: the days show they take it. */
  dragging?: boolean;
}) {
  const isPhone = useIsPhone();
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

  const { stops } = overview;
  const index = stop ? stops.indexOf(stop) : -1;
  // Outside every Stop (at Home, or a gap in the route) the row leads to the Stops around the day.
  const date = days[0]?.date ?? "";
  const before = stop ? stops[index - 1] : stops.findLast((s) => s.departDate < date);
  const after = stop ? stops[index + 1] : stops.find((s) => s.arriveDate > date);
  const nameOf = (s: Overview["stops"][number]) => destinationOf(overview, s.destinationId)?.name ?? "";
  const neighbour = (s: Overview["stops"][number] | undefined) =>
    s && { number: s.number, name: nameOf(s), onSelect: () => onStop(s.id) };
  const name = stop ? nameOf(stop) : before && after ? "Between Stops" : overview.trip.homeName;

  const all = stop && {
    name,
    nights: stopNights(stop, today),
    line: open ? `${open}\u00a0open` : "",
    label: `All of ${name}${open ? `, ${open} open` : ""}`,
  };
  const barDays = days.map((d) => {
    const isToday = d.date === today;
    const out = outings?.get(d.date) ?? [];
    const visits = d.visits ? plural(d.visits, "Visit") : null;
    const line = d.isTravelDay ? "Travel Day" : (out[0]?.area.name ?? visits ?? "Free");
    return {
      date: d.date,
      weekday: weekdayOf(d.date),
      dayOfMonth: String(+d.date.slice(8, 10)),
      when: d.date < today ? ("past" as const) : isToday ? ("today" as const) : undefined,
      planned: d.isTravelDay || out.length > 0 || d.visits > 0,
      // "Today · 3" leaves out the word there is no room for.
      line: isToday && line === visits ? String(d.visits) : isToday && line === "Free" ? "" : line,
      label: [
        `Day ${d.dayNumber} · ${shortDate(d.date)}`,
        d.title,
        d.isTravelDay && "Travel Day",
        ...out.map(outingWords),
        isToday && "today",
        visits ?? "No Visits",
      ]
        .filter(Boolean)
        .join(", "),
      tip: separated([shortDate(d.date), name, d.title]),
    };
  });
  const props = {
    label: `Scope of ${name}`,
    all,
    days: barDays,
    selected: day,
    onScope,
    previous: neighbour(before),
    next: neighbour(after),
    dragging,
    hover,
  };
  return isPhone ? <PhoneScopes {...props} /> : <ScopeBar {...props} stop={stop?.number} />;
}

/** The phone's row of the same: it scrolls sideways, with the Stops before and after at its ends. */
function PhoneScopes({
  label,
  all,
  days,
  selected,
  onScope,
  previous,
  next,
  dragging,
  hover,
}: Parameters<typeof ScopeBar>[0]) {
  // Keeps the scope shown in view, scrolling only the row, never the page. The way to the previous Stop
  // waits to the left of it.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const row = list.current;
    const shown = row?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
    if (!row || !shown) return;
    const left = shown.offsetLeft - row.offsetLeft;
    const first = row.querySelector<HTMLElement>("[data-first]")!.offsetLeft - row.offsetLeft;
    row.scrollLeft = Math.max(first - 10, left - (row.clientWidth - shown.offsetWidth) / 2);
  }, [selected]);
  const neighbour = (to: typeof next, text: string, arrow: string) =>
    to && (
      <li className={styles.neighbour}>
        <button
          type="button"
          className={styles.scope}
          aria-label={`${text}: ${to.name}`}
          onClick={to.onSelect}
        >
          <span className={styles.scopeTop}>{arrow} Stop</span>
          <span className={styles.scopeStop}>
            {to.number} {to.name}
          </span>
        </button>
      </li>
    );
  return (
    <nav aria-label={label} className={styles.scopeRow}>
      <ol ref={list} className={styles.scopes}>
        {neighbour(previous, "Previous Stop", "‹")}
        {all && (
          <li data-first="">
            <button
              type="button"
              className={styles.scope}
              aria-current={selected === undefined ? "true" : undefined}
              aria-label={all.label}
              onClick={() => onScope(undefined)}
            >
              <span className={styles.scopeTop}>{all.line}</span>
              <span className={styles.scopeDay}>All</span>
            </button>
          </li>
        )}
        {days.map((d, i) => (
          <li key={d.date} data-first={!all && i === 0 ? "" : undefined}>
            <button
              type="button"
              className={styles.scope}
              data-drop-date={d.date}
              data-dragging={dragging || undefined}
              data-hover={hover === d.date || undefined}
              data-when={d.when}
              aria-current={d.date === selected ? "date" : undefined}
              aria-label={d.label}
              onClick={() => onScope(d.date)}
            >
              <span className={styles.scopeTop}>{d.weekday}</span>
              <span className={styles.scopeDay}>{d.dayOfMonth}</span>
            </button>
          </li>
        ))}
        {neighbour(next, "Next Stop", "›")}
      </ol>
    </nav>
  );
}
