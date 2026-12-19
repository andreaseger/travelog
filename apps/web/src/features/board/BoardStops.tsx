import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { LabelTab, StopCode } from "../../components/index.ts";
import { useRouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { tripClock } from "../tripClock.ts";
import { plural } from "../route/format.ts";
import { StopStays } from "../route/StopStays.tsx";
import { boardDays, shortDate, type BoardDay } from "./logic.ts";
import styles from "./BoardStops.module.css";

const stopCode = (n: number) => String(n).padStart(2, "0");

/**
 * The days this board plans for, one chip per day linking to its Day Plan with its Visit count:
 * the days of the Destination's Stops (grouped by Stop when there are several), of its base's for
 * a Day Trip, or the Travel Days of a Stopover. The chips scroll sideways, with today in view.
 */
export function BoardDays({
  tripId,
  overview,
  destinationId,
}: {
  tripId: string;
  overview: Overview;
  destinationId: string;
}) {
  const days = boardDays(overview, destinationId);
  const today = tripClock(overview).date;
  const strips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chip = strips.current?.querySelector<HTMLElement>('[aria-current="date"]');
    const strip = chip?.closest("ul");
    // Scroll only the strip (scrollIntoView would move the page too), with the day before in view.
    const before = chip?.parentElement?.previousElementSibling as HTMLElement | null | undefined;
    if (chip && strip) strip.scrollLeft = (before ?? chip).offsetLeft;
  }, [today]);
  if (!days.length) return null;

  const groups: { stop: number; days: BoardDay[] }[] = [];
  for (const day of days) {
    const last = groups.at(-1);
    if (last?.stop === day.stop) last.days.push(day);
    else groups.push({ stop: day.stop, days: [day] });
  }
  const several = groups.length > 1;
  const visitsOn = new Map(overview.days.map((d) => [d.date, d.visits]));
  const nameOf = (stop: number) => {
    const id = overview.stops[stop - 1]?.destinationId;
    return overview.destinations.find((d) => d.id === id)?.name ?? "";
  };

  return (
    <section className={styles.section} aria-label="Days">
      <LabelTab as="h2">Days</LabelTab>
      <div ref={strips} className={styles.groups}>
        {groups.map((group) => (
          <div key={group.stop} className={styles.group}>
            {several && <StopCode stop={group.stop} label={nameOf(group.stop)} />}
            <ul
              className={styles.strip}
              aria-label={several ? `Days of Stop ${stopCode(group.stop)}` : "Days"}
            >
              {group.days.map((day) => {
                const visits = visitsOn.get(day.date) ?? 0;
                const meta = [
                  day.date === today && "Today",
                  visits ? plural(visits, "Visit") : "No Visits",
                  day.isTravelDay && "Travel Day",
                ].filter(Boolean);
                return (
                  <li key={day.date}>
                    <Link
                      to="/trips/$tripId/days/$date"
                      params={{ tripId, date: day.date }}
                      className={styles.chip}
                      aria-current={day.date === today ? "date" : undefined}
                      aria-label={`${shortDate(day.date)} · Day ${day.dayNumber}: ${meta.join(", ")}`}
                    >
                      <span className={styles.chipDay}>
                        {shortDate(day.date)} · Day {day.dayNumber}
                      </span>
                      <span className={visits ? styles.chipMeta : `${styles.chipMeta} ${styles.none}`}>
                        {meta.join(" · ")}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * The Stays of the Destination's own Stops (a Day Trip sleeps at its base), each with its dates,
 * times and Booking Status, Edit, and "Add a Stay": the same list and form as the Route's Stop.
 */
export function BoardStays({
  tripId,
  overview,
  destinationId,
}: {
  tripId: string;
  overview: Overview;
  destinationId: string;
}) {
  const mutations = useRouteMutations(tripId);
  const stops = overview.stops.filter((s) => s.destinationId === destinationId);
  if (!stops.length) return null;
  const several = stops.length > 1;
  return (
    <section className={styles.section} aria-label="Stays">
      <LabelTab as="h2">Stays</LabelTab>
      {stops.map((stop) => (
        <div key={stop.id} className={styles.stays}>
          {several && (
            <p className={styles.stopLine}>
              <StopCode stop={stop.number} label={`Stop ${stopCode(stop.number)}`} />
              {shortDate(stop.arriveDate)} → {shortDate(stop.departDate)} · {plural(stop.nights, "night")}
            </p>
          )}
          <StopStays tripId={tripId} overview={overview} stop={stop} mutations={mutations} editable rows />
        </div>
      ))}
    </section>
  );
}
