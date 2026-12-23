import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../components/Button.tsx";
import { StatusChip, type BookingStatus } from "../../components/Chip.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Separated } from "../../components/Separated.tsx";
import { Menu } from "../../components/Menu.tsx";
import { useToast } from "../../components/Toast.tsx";
import { stopQuery, type RouteMutations, type Stay } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { PriceText } from "../PriceField.tsx";
import { bookingStatuses, StayForm } from "./forms.tsx";
import { formatDate, formatShortDate } from "./format.ts";
import { destinationName } from "./RouteTimeline.tsx";
import { destinationOf } from "../TripFrame.tsx";
import { todoOwner } from "./timeline.ts";
import styles from "./Route.module.css";
import stayStyles from "./Stay.module.css";

/**
 * A Stop's Stays with their dates, times and Booking Status: Edit opens the Stay form in place,
 * and "Add a Stay" opens a new one. The Route's Stop detail shows them as cards with everything;
 * the Stop view as compact rows (`rows`), to keep its Ideas in view.
 */
export function StopStays({
  tripId,
  overview,
  stop,
  mutations,
  editable,
  rows = false,
  edit,
  onEdited,
}: {
  tripId: string;
  overview: Overview;
  stop: Overview["stops"][number];
  mutations: RouteMutations;
  editable: boolean;
  rows?: boolean;
  /** Opens the form of this Stay to change its dates, or a new one ("new"). */
  edit?: string;
  /** That form was saved or closed. */
  onEdited?: () => void;
}) {
  const toast = useToast();
  const detail = useQuery(stopQuery(tripId, stop.id));
  const [stayForm, setOpenForm] = useState<string | null>(edit ?? null); // a Stay id, or "new"
  const [asked, setAsked] = useState(edit);
  if (asked !== edit) {
    setAsked(edit);
    if (edit) setOpenForm(edit);
  }
  const setStayForm = (form: string | null) => {
    setOpenForm(form);
    if (!form && edit) onEdited?.();
  };
  const { currency } = destinationOf(overview, stop.destinationId) ?? overview.trip;
  const { name } = destinationName(overview, stop.destinationId);
  const stays = detail.data?.stays ?? [];
  const conflictStays = new Set(
    overview.todos
      .filter((t) => {
        const owner = todoOwner(overview, t);
        return t.kind === "conflict" && owner?.type === "stop" && owner.id === stop.id;
      })
      .map((t) => t.link.id),
  );
  const search = { tripId, destinationId: stop.destinationId };

  const deleteStay = (stay: Stay) =>
    mutations.deleteStay.mutate(stay.id, {
      onSuccess: () =>
        toast.undoable(`${stay.name} deleted`, () => {
          const { id, stopId: sid, createdAt: _c, updatedAt: _u, ...values } = stay;
          mutations.createStay.mutate({ ...values, id, stopId: sid } as Parameters<
            typeof mutations.createStay.mutate
          >[0]);
        }),
    });

  return (
    <>
      {detail.isPending && <p className={styles.muted}>Loading…</p>}
      {stays.length === 0 && !detail.isPending && (
        <p className={styles.muted}>No Stay yet: where will you sleep in {name}?</p>
      )}
      {stays.map((stay) =>
        stayForm === stay.id ? (
          <InView key={stay.id} when={edit === stay.id}>
            <StayForm
              stop={{ ...stop, name }}
              stay={stay}
              pickDates={edit === stay.id}
              currency={currency}
              busy={mutations.updateStay.isPending}
              search={search}
              onSubmit={(values) =>
                mutations.updateStay.mutateAsync({ id: stay.id, ...values }).then(() => setStayForm(null))
              }
              onCancel={() => setStayForm(null)}
            />
          </InView>
        ) : rows ? (
          <StayRow
            key={stay.id}
            stay={stay}
            conflict={conflictStays.has(stay.id)}
            onEdit={editable ? () => setStayForm(stay.id) : undefined}
          />
        ) : (
          <StayCard
            key={stay.id}
            stay={stay}
            conflict={conflictStays.has(stay.id)}
            editable={editable}
            onEdit={() => setStayForm(stay.id)}
            onStatus={(bookingStatus) => mutations.updateStay.mutate({ id: stay.id, bookingStatus })}
            onDelete={() => deleteStay(stay)}
          />
        ),
      )}
      {editable &&
        (stayForm === "new" ? (
          <InView when={edit === "new"}>
            <StayForm
              stop={{ ...stop, name }}
              currency={currency}
              busy={mutations.createStay.isPending}
              search={search}
              onSubmit={(values) =>
                mutations.createStay
                  .mutateAsync({ ...values, id: crypto.randomUUID(), stopId: stop.id })
                  .then(() => setStayForm(null))
              }
              onCancel={() => setStayForm(null)}
            />
          </InView>
        ) : (
          <div className={styles.actions}>
            <Button variant={rows ? "quiet" : "secondary"} icon="add" onClick={() => setStayForm("new")}>
              Add a Stay
            </Button>
          </div>
        ))}
    </>
  );
}

/** Brings a form that was opened from elsewhere into view: it can be far down the pane. */
function InView({ when, children }: { when: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (when) box.current?.scrollIntoView({ block: "start" });
  }, [when]);
  return <div ref={box}>{children}</div>;
}

/** "17 Dec 15:00 → 24 Dec 11:00", each end kept on one line. */
const stayDates = (stay: Stay) => {
  const end = (date: string, time: string | null) =>
    `${formatShortDate(date)}${time ? ` ${time}` : ""}`.replaceAll(" ", "\u00a0");
  return `${end(stay.checkInDate, stay.checkInTime)} → ${end(stay.checkOutDate, stay.checkOutTime)}`;
};

/** One Stay in two lines: name and Booking Status, then dates and times, and Edit. */
function StayRow({ stay, conflict, onEdit }: { stay: Stay; conflict: boolean; onEdit?: () => void }) {
  return (
    <article className={stayStyles.row} aria-label={stay.name}>
      <Icon name="bed" size={20} className={stayStyles.rowIcon} />
      <h4 className={stayStyles.rowName}>{stay.name}</h4>
      <StatusChip status={(conflict ? "conflict" : stay.bookingStatus) as BookingStatus} size="s" />
      <span className={stayStyles.rowDates}>
        <Separated
          parts={[
            stayDates(stay),
            stay.price !== null && stay.currency && (
              <PriceText key="price" price={stay.price} currency={stay.currency} />
            ),
          ]}
        />
      </span>
      {onEdit && (
        <Button variant="quiet" icon="edit" aria-label={`Edit ${stay.name}`} onClick={onEdit}>
          Edit
        </Button>
      )}
    </article>
  );
}

function StayCard({
  stay,
  conflict,
  editable,
  onEdit,
  onStatus,
  onDelete,
}: {
  stay: Stay;
  conflict: boolean;
  editable: boolean;
  onEdit: () => void;
  onStatus: (status: Stay["bookingStatus"]) => void;
  onDelete: () => void;
}) {
  return (
    <article className={styles.card} aria-label={stay.name}>
      <div className={styles.cardHead}>
        <h4 className={styles.cardTitle}>
          <Icon name="bed" size={18} /> {stay.name}
        </h4>
        <StatusChip status={(conflict ? "conflict" : stay.bookingStatus) as BookingStatus} size="s" />
      </div>
      <span className={`${styles.small}`}>
        <span className={styles.mono}>
          {formatDate(stay.checkInDate)}
          {stay.checkInTime && ` ${stay.checkInTime}`} → {formatDate(stay.checkOutDate)}
          {stay.checkOutTime && ` ${stay.checkOutTime}`}
        </span>
      </span>
      {(stay.address || stay.bookingRef || stay.price !== null) && (
        <span className={`${styles.ticket} ${styles.small}`}>
          {stay.address && <span>{stay.address}</span>}
          {stay.price !== null && stay.currency && (
            <span className={styles.mono}>
              <PriceText price={stay.price} currency={stay.currency} />
            </span>
          )}
          {stay.bookingRef && <span className={styles.mono}>Ref {stay.bookingRef}</span>}
        </span>
      )}
      {editable && (
        <div className={styles.actions}>
          <Button variant="quiet" icon="edit" onClick={onEdit}>
            Edit
          </Button>
          <Menu
            label={`Booking Status of ${stay.name}`}
            icon="sell"
            align="start"
            items={[
              ...bookingStatuses.map((s) => ({
                id: s.value,
                label: `Mark as ${s.label.toLowerCase()}`,
                disabled: s.value === stay.bookingStatus,
                onSelect: () => onStatus(s.value),
              })),
              {
                id: "delete",
                label: "Delete Stay",
                icon: "delete",
                danger: true,
                separated: true,
                onSelect: onDelete,
              },
            ]}
          />
        </div>
      )}
    </article>
  );
}
