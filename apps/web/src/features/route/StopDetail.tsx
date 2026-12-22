import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { resizeStop, type ResizeMode } from "@travelog/domain/rules";
import { Button, IconButton } from "../../components/Button.tsx";
import { LabelTab, StopCode } from "../../components/Chip.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { PlaceName } from "../../components/Row.tsx";
import { useToast } from "../../components/Toast.tsx";
import { ideasQuery } from "../../data/board.ts";
import { useDeleteDestination, type RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationLosses } from "../board/logic.ts";
import { stopLink } from "../stop/links.ts";
import { formatDate, plural } from "./format.ts";
import { destinationName } from "./RouteTimeline.tsx";
import { todoOwner } from "./timeline.ts";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { StopStays } from "./StopStays.tsx";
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
 * one), its Stays, the To-dos about it, and the way into it: its Ideas, days and notes.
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
  onOpen,
  stay,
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
  onOpen: OpenRoute;
  /** The Stay whose form is open to change its dates, or "new". */
  stay?: string;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const stop = overview.stops.find((s) => s.id === stopId);
  const [draft, setDraft] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [alsoDestination, setAlsoDestination] = useState(false);
  const deleteDestination = useDeleteDestination(tripId);
  // The last Stop at a Destination can take the Destination along; its Ideas say what that loses.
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
      <Button
        variant="primary"
        icon="zoom_in"
        fullWidth
        onClick={() => void navigate(stopLink(tripId, overview, stop.id))}
      >
        Open {name}
      </Button>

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
        overview={overview}
        onOpen={onOpen}
        generated={generated}
        linkIds={[stop.id, ...stop.stays.map((s) => s.id)]}
      />

      <section className={styles.section} aria-label="Stays">
        <div className={styles.sectionHead}>
          <LabelTab as="h3">Stays</LabelTab>
        </div>
        <StopStays
          tripId={tripId}
          overview={overview}
          stop={stop}
          mutations={mutations}
          editable
          edit={stay}
          onEdited={() => onOpen({ stop: stop.id })}
        />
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
                          message: destination ? `${name} deleted with its Ideas` : `${name} deleted`,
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
