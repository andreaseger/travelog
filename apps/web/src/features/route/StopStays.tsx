import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  DetailForm,
  DetailSection,
  Icon,
  IconButton,
  Menu,
  StatusMark,
  useToast,
  type BookingStatus,
} from "../../components/index.ts";
import { stopQuery, type RouteMutations, type Stay } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { PriceText } from "../PriceField.tsx";
import { bookingStatuses, StayForm } from "./forms.tsx";
import { formatShortDate } from "./format.ts";
import { destinationName } from "./RouteTimeline.tsx";
import { destinationOf, todayIso } from "../TripFrame.tsx";
import { todoOwner } from "./timeline.ts";
import styles from "./Route.module.css";
import stayStyles from "./Stay.module.css";

/**
 * A Stop's Stays with their dates, times and Booking Status: Edit opens the Stay form in place, and
 * `+` beside the heading a new one.
 */
export function StopStays({
  tripId,
  overview,
  stop,
  mutations,
  edit,
  onEdited,
}: {
  tripId: string;
  overview: Overview;
  stop: Overview["stops"][number];
  mutations: RouteMutations;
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
  const today = todayIso(overview);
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
    <DetailSection
      title="Stays"
      action={
        stayForm !== "new" && <IconButton icon="add" label="Add a Stay" onClick={() => setStayForm("new")} />
      }
    >
      {detail.isPending && <p className={styles.quiet}>Loading…</p>}
      {stays.length === 0 && !detail.isPending && stayForm !== "new" && (
        <p className={styles.quiet}>No Stay yet: where will you sleep in {name}?</p>
      )}
      {stays.map((stay) =>
        stayForm === stay.id ? (
          <DetailForm key={stay.id} title="Edit Stay">
            <InView when={edit === stay.id}>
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
          </DetailForm>
        ) : (
          <StayRow
            key={stay.id}
            stay={stay}
            conflict={conflictStays.has(stay.id)}
            past={stay.checkOutDate <= today}
            onEdit={() => setStayForm(stay.id)}
            onStatus={(bookingStatus) => mutations.updateStay.mutate({ id: stay.id, bookingStatus })}
            onDelete={() => deleteStay(stay)}
          />
        ),
      )}
      {stayForm === "new" && (
        <DetailForm title="New Stay">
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
        </DetailForm>
      )}
    </DetailSection>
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

/** One Stay: its name, dates and times, address and booking, and its mark. */
function StayRow({
  stay,
  conflict,
  past,
  onEdit,
  onStatus,
  onDelete,
}: {
  stay: Stay;
  conflict: boolean;
  past: boolean;
  onEdit: () => void;
  onStatus: (status: Stay["bookingStatus"]) => void;
  onDelete: () => void;
}) {
  return (
    <article className={stayStyles.row} aria-label={stay.name}>
      <Icon name="bed" size={20} className={stayStyles.icon} />
      <div className={stayStyles.text}>
        <h4 className={stayStyles.name}>{stay.name}</h4>
        <p>{stayDates(stay)}</p>
        {stay.address && <p>{stay.address}</p>}
        {stay.price !== null && stay.currency && (
          <p>
            <PriceText price={stay.price} currency={stay.currency} />
          </p>
        )}
        {stay.bookingRef && <p>Ref {stay.bookingRef}</p>}
      </div>
      <div className={stayStyles.actions}>
        <IconButton icon="edit" label={`Edit ${stay.name}`} onClick={onEdit} />
        <Menu
          label={`Booking Status of ${stay.name}`}
          items={[
            ...bookingStatuses.map((s) => ({
              id: s.value,
              label: `Mark as ${s.label.toLowerCase()}`,
              disabled: s.value === stay.bookingStatus,
              onSelect: () => onStatus(s.value),
            })),
            { id: "delete", label: "Delete Stay", icon: "delete", separated: true, onSelect: onDelete },
          ]}
        />
        <StatusMark status={(conflict ? "conflict" : stay.bookingStatus) as BookingStatus} past={past} />
      </div>
    </article>
  );
}
