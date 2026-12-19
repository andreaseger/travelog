import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { resizeStop, type ResizeMode } from "@travelog/domain/rules";
import { Button, IconButton } from "../../components/Button.tsx";
import { LabelTab, StatusChip, StopCode, type BookingStatus } from "../../components/Chip.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Menu } from "../../components/Menu.tsx";
import { PlaceName } from "../../components/Row.tsx";
import { useToast } from "../../components/Toast.tsx";
import { ideasQuery } from "../../data/board.ts";
import { stopQuery, useDeleteDestination, type RouteMutations, type Stay } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationLosses } from "../board/logic.ts";
import { bookingStatuses, StayForm } from "./forms.tsx";
import { formatDate, formatMoney, plural } from "./format.ts";
import { destinationName } from "./RouteTimeline.tsx";
import { todoOwner } from "./timeline.ts";
import { LinkedTodos } from "./TodoPanel.tsx";
import styles from "./Route.module.css";

export function DetailHead({ label, onClose }: { label: string; onClose?: () => void }) {
  return (
    <div className={styles.detailHead}>
      <LabelTab>{label}</LabelTab>
      {onClose && <IconButton icon="close" label="Close details" onClick={onClose} />}
    </div>
  );
}

/**
 * A Stop: its dates, nights (− and + with the choice to shift later Stops or shorten the next
 * one), its Stays, the To-dos about it, and a way to its Destination's notes and Ideas.
 */
export function StopDetail({
  tripId,
  overview,
  stopId,
  mutations,
  editable = true,
  onClose,
  onDeleted,
  onInsertStop,
}: {
  tripId: string;
  overview: Overview;
  stopId: string;
  mutations: RouteMutations;
  editable?: boolean;
  /** Left out inside a sheet, which has its own close button. */
  onClose?: () => void;
  onDeleted: () => void;
  /** Opens the new-Stop form at a 0-based position. */
  onInsertStop?: (position: number) => void;
}) {
  const toast = useToast();
  const detail = useQuery(stopQuery(tripId, stopId));
  const stop = overview.stops.find((s) => s.id === stopId);
  const [draft, setDraft] = useState<number | null>(null);
  const [stayForm, setStayForm] = useState<string | null>(null); // a Stay id, or "new"
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [alsoDestination, setAlsoDestination] = useState(false);
  const deleteDestination = useDeleteDestination(tripId);
  // The last Stop at a Destination can take the Destination along; its board says what that loses.
  const lastAtDestination =
    !!stop && overview.stops.filter((s) => s.destinationId === stop.destinationId).length === 1;
  const ideas = useQuery({
    ...ideasQuery(tripId, stop?.destinationId ?? ""),
    enabled: lastAtDestination && confirmDelete,
  });
  if (!stop) return null;

  const { name, local } = destinationName(overview, stop.destinationId);
  const next = overview.stops[stop.number];
  const nextName = next ? destinationName(overview, next.destinationId).name : null;
  const nights = draft ?? stop.nights;
  const delta = nights - stop.nights;
  const generated = overview.todos.filter((t) => {
    const owner = todoOwner(overview, t);
    return owner?.type === "stop" && owner.id === stop.id;
  });
  const stays = detail.data?.stays ?? [];
  const conflictStays = new Set(generated.filter((t) => t.kind === "conflict").map((t) => t.link.id));

  // The server's own rule, run here first, so a change it would refuse says why before it is sent.
  const refusal = (mode: ResizeMode) => {
    if (delta === 0) return undefined;
    const result = resizeStop({
      trip: overview.trip,
      stops: overview.stops.map((s) => ({ ...s, position: s.number - 1 })),
      destinationNames: new Map(overview.destinations.map((d) => [d.id, d.name])),
      stays: [],
      legs: [],
      options: [],
      segments: [],
      stopId: stop.id,
      nights,
      mode,
    });
    return result.ok ? undefined : result.error;
  };
  const shiftRefused = refusal("shift");
  const days = plural(Math.abs(delta), "day");
  const freed = plural(Math.abs(delta), "night");

  const resize = (mode: ResizeMode) => {
    const before = stop.nights;
    mutations.resizeStop.mutate(
      { id: stop.id, nights, mode },
      {
        onSuccess: () => {
          setDraft(null);
          toast.undoable(`${name}: ${plural(nights, "night")}`, () =>
            mutations.resizeStop.mutate({ id: stop.id, nights: before, mode }),
          );
        },
      },
    );
  };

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
    <div className={styles.pane}>
      {onClose && <DetailHead label={`Stop ${String(stop.number).padStart(2, "0")}`} onClose={onClose} />}
      <div className={styles.titleRow}>
        <StopCode stop={stop.number} size="m" label={name} />
        <h2 className={styles.h2}>
          <PlaceName name={name} local={local} />
        </h2>
      </div>
      <dl className={styles.facts}>
        <dt>Arrive</dt>
        <dd className={styles.mono}>{formatDate(stop.arriveDate)}</dd>
        <dt>Depart</dt>
        <dd className={styles.mono}>{formatDate(stop.departDate)}</dd>
      </dl>

      <section className={styles.section} aria-label="Nights">
        <div className={styles.stepper}>
          {editable && (
            <IconButton
              icon="remove"
              label="One night less"
              disabledReason={nights <= 1 ? "A Stop needs at least one night" : undefined}
              onClick={() => setDraft(nights - 1)}
            />
          )}
          <span className={styles.stepperValue}>
            <span className={styles.monoLarge}>{nights}</span>
          </span>
          {editable && <IconButton icon="add" label="One night more" onClick={() => setDraft(nights + 1)} />}
          <span className={styles.muted}>{nights === 1 ? "night" : "nights"}</span>
        </div>
        {delta !== 0 && (
          <fieldset className={styles.choice} aria-label="Change nights">
            <p>
              <strong>
                {stop.nights} → {plural(nights, "night")}
              </strong>{" "}
              in {name}. What should move?
            </p>
            {next ? (
              <>
                <Button
                  variant="primary"
                  busy={mutations.resizeStop.isPending}
                  disabledReason={shiftRefused}
                  onClick={() => resize("shift")}
                >
                  Shift later Stops
                </Button>
                {!shiftRefused && (
                  <span className={`${styles.small} ${styles.muted}`}>
                    {delta > 0
                      ? `Every later Stop moves ${days} later, into the free nights before the Trip's end.`
                      : `Every later Stop moves ${days} earlier. The Trip's end stays, so ${freed} before it have no Stop.`}
                  </span>
                )}
                <Button
                  busy={mutations.resizeStop.isPending}
                  disabledReason={
                    next.nights - delta < 1 ? `${nextName} would have no nights left` : refusal("shorten")
                  }
                  onClick={() => resize("shorten")}
                >
                  {delta > 0 ? `Shorten ${nextName}` : `Lengthen ${nextName}`}
                </Button>
                <span className={`${styles.small} ${styles.muted}`}>
                  {nextName} {delta > 0 ? "starts later" : "starts earlier"}: {next.nights} →{" "}
                  {plural(next.nights - delta, "night")}. Nothing else moves.
                </span>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  busy={mutations.resizeStop.isPending}
                  disabledReason={shiftRefused}
                  onClick={() => resize("shift")}
                >
                  {`Change to ${plural(nights, "night")}`}
                </Button>
                {!shiftRefused && (
                  <span className={`${styles.small} ${styles.muted}`}>
                    {delta > 0
                      ? `${name} takes ${plural(delta, "free night")} before the Trip's end.`
                      : `The Trip's end stays, so ${freed} before it have no Stop.`}
                  </span>
                )}
              </>
            )}
            <span className={`${styles.small} ${styles.muted}`}>
              Booked Legs and Stays never move; any that no longer fit become Conflicts.
            </span>
            <Button variant="quiet" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </fieldset>
        )}
      </section>

      <LinkedTodos
        tripId={tripId}
        generated={generated}
        linkIds={[stop.id, ...stop.stays.map((s) => s.id)]}
      />

      <section className={styles.section} aria-label="Stays">
        <div className={styles.sectionHead}>
          <LabelTab as="h3">Stays</LabelTab>
        </div>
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
      </section>

      <section className={styles.section} aria-label="Destination">
        <LabelTab as="h3">Destination</LabelTab>
        <Link
          to="/trips/$tripId/board/$destinationId"
          params={{ tripId, destinationId: stop.destinationId }}
          className={styles.linkButton}
        >
          {name}: notes and Ideas →
        </Link>
      </section>

      {editable && (
        <div className={styles.actions}>
          {onInsertStop && (
            <>
              <Button icon="vertical_align_top" onClick={() => onInsertStop(stop.number - 1)}>
                Insert a Stop before
              </Button>
              <Button icon="vertical_align_bottom" onClick={() => onInsertStop(stop.number)}>
                Insert a Stop after
              </Button>
            </>
          )}
          <Button
            variant="danger"
            icon="delete"
            onClick={() => {
              mutations.deleteStop.reset();
              setAlsoDestination(false);
              setConfirmDelete(true);
            }}
          >
            Delete Stop
          </Button>
        </div>
      )}
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        label="Delete Stop"
        title={`Delete ${name}?`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              icon="delete"
              busy={mutations.deleteStop.isPending || deleteDestination.isPending}
              onClick={() =>
                mutations.deleteStop.mutate(stop.id, {
                  onSuccess: () => {
                    setConfirmDelete(false);
                    onDeleted();
                    // The detail closes now; the Destination goes after its Stop, and the toast waits for both.
                    const destination =
                      lastAtDestination && alsoDestination
                        ? deleteDestination.mutateAsync(stop.destinationId)
                        : null;
                    void (destination ?? Promise.resolve()).then(
                      () =>
                        toast.show({
                          message: destination
                            ? `${name} deleted from the route and the board`
                            : `${name} deleted`,
                          icon: "delete",
                        }),
                      () => {}, // useDeleteDestination shows the error.
                    );
                  },
                })
              }
            >
              Delete
            </Button>
          </>
        }
      >
        <p>
          The Stop's {plural(stop.stays.length, "Stay")} and the Legs to and from it are deleted too.
          {!(lastAtDestination && alsoDestination) && " The Destination and its Ideas stay."} Booked Stays and
          Legs have to be cancelled first.
        </p>
        {lastAtDestination && (
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={alsoDestination}
              onChange={(event) => setAlsoDestination(event.target.checked)}
            />
            <span>
              Also delete {name}
              <small>
                {ideas.data
                  ? (destinationLosses(ideas.data, false) ?? "It has no Ideas, so nothing else goes.")
                  : `This is the last Stop at ${name}.`}
              </small>
            </span>
          </label>
        )}
        {mutations.deleteStop.error && (
          <p className={styles.error} role="alert">
            {mutations.deleteStop.error.message}
          </p>
        )}
      </Dialog>
    </div>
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
