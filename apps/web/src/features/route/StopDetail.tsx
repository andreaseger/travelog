import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { resizeStop, type ResizeMode } from "@travelog/domain/rules";
import {
  Button,
  DetailActions,
  DetailHead,
  Details,
  Dialog,
  Facts,
  IconButton,
  useToast,
} from "../../components/index.ts";
import { useDeleteDestination, type RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { useDestinationPicture } from "../pictures/useDestinationPicture.ts";
import { stopLink } from "../stop/links.ts";
import { formatDate, plural } from "./format.ts";
import { destinationName } from "./RouteTimeline.tsx";
import { todoOwner } from "./timeline.ts";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { StopStays } from "./StopStays.tsx";
import { LinkedTodos } from "./TodoPanel.tsx";
import styles from "./Route.module.css";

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
  returnTo,
}: {
  tripId: string;
  overview: Overview;
  stopId: string;
  mutations: RouteMutations;
  editable?: boolean;
  onClose?: () => void;
  onDeleted: () => void;
  /** Opens the new-Stop form at a 0-based position. */
  onInsertStop?: (position: number) => void;
  onOpen: OpenRoute;
  /** The Stay whose details, or "new" whose form, it is back from. */
  returnTo?: string | null;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const stop = overview.stops.find((s) => s.id === stopId);
  const [draft, setDraft] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [alsoDestination, setAlsoDestination] = useState(false);
  const deleteDestination = useDeleteDestination(tripId);
  const picture = useDestinationPicture(
    tripId,
    overview.destinations.find((d) => d.id === stop?.destinationId),
  );
  // The last Stop at a Destination can take the Destination along; the Ideas there stay on the Trip.
  const lastAtDestination =
    !!stop && overview.stops.filter((s) => s.destinationId === stop.destinationId).length === 1;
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
    mutations.resizeStop.mutate(
      { id: stop.id, nights, mode },
      {
        onSuccess: ({ undo }) => {
          setDraft(null);
          toast.undoable(`${name}: ${plural(nights, "night")}`, () => mutations.undo.mutate(undo));
        },
      },
    );
  };

  return (
    <Details>
      {picture.cover}
      <DetailHead
        kind={`Stop ${stop.number}`}
        title={name}
        local={local}
        actions={picture.find}
        onClose={onClose}
      />
      <Facts
        facts={[
          { label: "Arrive", value: formatDate(stop.arriveDate) },
          { label: "Depart", value: formatDate(stop.departDate) },
          {
            label: "Nights",
            value: (
              <span className={styles.stepper}>
                {editable && (
                  <IconButton
                    icon="remove"
                    label="One night less"
                    disabledReason={nights <= 1 ? "A Stop needs at least one night" : undefined}
                    onClick={() => setDraft(nights - 1)}
                  />
                )}
                <strong>{nights}</strong>
                {editable && (
                  <IconButton icon="add" label="One night more" onClick={() => setDraft(nights + 1)} />
                )}
              </span>
            ),
          },
        ]}
      />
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
                <span className={styles.quiet}>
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
              <span className={styles.quiet}>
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
                <span className={styles.quiet}>
                  {delta > 0
                    ? `${name} takes ${plural(delta, "free night")} before the Trip's end.`
                    : `The Trip's end stays, so ${freed} before it have no Stop.`}
                </span>
              )}
            </>
          )}
          <span className={styles.quiet}>
            Booked Legs and Stays never move; any that no longer fit become Conflicts.
          </span>
          <Button onClick={() => setDraft(null)}>Cancel</Button>
        </fieldset>
      )}
      {draft === null && (
        <div className={styles.lead}>
          <Button fullWidth onClick={() => void navigate(stopLink(tripId, overview, stop.id))}>
            Open {name}
          </Button>
        </div>
      )}

      <LinkedTodos
        tripId={tripId}
        overview={overview}
        mutations={mutations}
        onOpen={onOpen}
        generated={generated}
        linkIds={[stop.id, ...stop.stays.map((s) => s.id)]}
      />

      <StopStays
        overview={overview}
        stop={stop}
        onOpen={(stay) => onOpen({ stop: stop.id, stay })}
        returnTo={returnTo}
      />

      {editable && (
        <DetailActions>
          {onInsertStop && (
            <>
              <Button variant="text" onClick={() => onInsertStop(stop.number - 1)}>
                Insert a Stop before
              </Button>
              <Button variant="text" onClick={() => onInsertStop(stop.number)}>
                Insert a Stop after
              </Button>
            </>
          )}
          <Button
            variant="text"
            onClick={() => {
              mutations.deleteStop.reset();
              setAlsoDestination(false);
              setConfirmDelete(true);
            }}
          >
            Delete Stop
          </Button>
        </DetailActions>
      )}
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${name}?`}
        actions={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button
              variant="danger"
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
                          message: `${name} deleted. Its Ideas are under Ideas`,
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
          {!(lastAtDestination && alsoDestination) && " The Destination and its notes stay."} Its Ideas stay
          on the Trip, under Ideas. Booked Stays and Legs have to be cancelled first.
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
                This is the last Stop at {name}. Its notes and To-dos' links go with it, its Ideas don't.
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
    </Details>
  );
}
