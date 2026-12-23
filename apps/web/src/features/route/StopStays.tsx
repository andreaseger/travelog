import { daysBetween } from "@travelog/domain/rules";
import { useEffect, useRef } from "react";
import {
  CategoryIcon,
  DetailSection,
  IconButton,
  ListRow,
  separated,
  StatusMark,
  type BookingStatus,
} from "../../components/index.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationOfStop } from "../nearness.ts";
import { todayIso } from "../TripFrame.tsx";
import { formatDateRange, plural } from "./format.ts";
import type { OpenStay } from "./StayPanel.tsx";
import { shortConflict } from "./timeline.ts";
import routeStyles from "./Route.module.css";
import styles from "./Stay.module.css";

/** A Stop's Stays, one short row each: a row opens its details, `+` the form for a new one. */
export function StopStays({
  overview,
  stop,
  open,
  onOpen,
  returnTo,
}: {
  overview: Overview;
  stop: Overview["stops"][number];
  /** The Stay whose details are open, or "new". */
  open?: OpenStay | null;
  onOpen: (stay: OpenStay) => void;
  /** Back from this Stay's details, which took this list's place: the keyboard goes on from there. */
  returnTo?: OpenStay | null;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!returnTo) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-stay="${CSS.escape(returnTo)}"] button`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [returnTo]);
  const today = todayIso(overview);
  return (
    <div ref={list} className={styles.stays}>
      <DetailSection
        title="Stays"
        action={
          <span data-stay="new">
            <IconButton icon="add" label="Add a Stay" onClick={() => onOpen("new")} />
          </span>
        }
      >
        {stop.stays.length === 0 ? (
          <p className={routeStyles.quiet}>
            No Stay yet: where will you sleep in {destinationOfStop(overview, stop).name}?
          </p>
        ) : (
          <ul className={styles.list} data-under-line="">
            {stop.stays.map((stay) => {
              const conflict = overview.todos.find((t) => t.kind === "conflict" && t.link.id === stay.id);
              const why = conflict && shortConflict(overview, conflict);
              return (
                <li key={stay.id} data-stay={stay.id}>
                  <ListRow
                    media={<CategoryIcon category="stay" />}
                    title={stay.name}
                    meta={
                      why ? (
                        <span className={styles.why}>{why}</span>
                      ) : (
                        separated([
                          formatDateRange(stay.checkInDate, stay.checkOutDate),
                          plural(daysBetween(stay.checkInDate, stay.checkOutDate), "night"),
                        ])
                      )
                    }
                    trailing={
                      <StatusMark
                        status={conflict ? "conflict" : (stay.bookingStatus as BookingStatus)}
                        tip={why}
                        past={stay.checkOutDate <= today}
                      />
                    }
                    selected={open === stay.id}
                    onSelect={() => onOpen(stay.id)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </DetailSection>
    </div>
  );
}
