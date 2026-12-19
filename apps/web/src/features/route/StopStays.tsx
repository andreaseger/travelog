import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../components/Button.tsx";
import { StatusChip, type BookingStatus } from "../../components/Chip.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Menu } from "../../components/Menu.tsx";
import { useToast } from "../../components/Toast.tsx";
import { stopQuery, type RouteMutations, type Stay } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { bookingStatuses, StayForm } from "./forms.tsx";
import { formatDate, formatMoney } from "./format.ts";
import { destinationName } from "./RouteTimeline.tsx";
import { todoOwner } from "./timeline.ts";
import styles from "./Route.module.css";

/**
 * A Stop's Stays with their dates, times and Booking Status: Edit opens the Stay form in place,
 * and "Add a Stay" opens a new one. Used by the Route's Stop detail and the Destination board.
 */
export function StopStays({
  tripId,
  overview,
  stop,
  mutations,
  editable,
}: {
  tripId: string;
  overview: Overview;
  stop: Overview["stops"][number];
  mutations: RouteMutations;
  editable: boolean;
}) {
  const toast = useToast();
  const detail = useQuery(stopQuery(tripId, stop.id));
  const [stayForm, setStayForm] = useState<string | null>(null); // a Stay id, or "new"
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
          <StayForm
            key={stay.id}
            stop={{ ...stop, name }}
            stay={stay}
            currency={overview.trip.currency}
            busy={mutations.updateStay.isPending}
            search={search}
            onSubmit={(values) =>
              mutations.updateStay.mutateAsync({ id: stay.id, ...values }).then(() => setStayForm(null))
            }
            onCancel={() => setStayForm(null)}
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
          <StayForm
            stop={{ ...stop, name }}
            currency={overview.trip.currency}
            busy={mutations.createStay.isPending}
            search={search}
            onSubmit={(values) =>
              mutations.createStay
                .mutateAsync({ ...values, id: crypto.randomUUID(), stopId: stop.id })
                .then(() => setStayForm(null))
            }
            onCancel={() => setStayForm(null)}
          />
        ) : (
          <div className={styles.actions}>
            <Button icon="add" onClick={() => setStayForm("new")}>
              Add a Stay
            </Button>
          </div>
        ))}
    </>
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
            <span className={styles.mono}>{formatMoney(stay.price, stay.currency)}</span>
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
