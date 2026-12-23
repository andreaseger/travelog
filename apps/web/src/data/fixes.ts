import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import { useToast } from "../components/Toast.tsx";
import { type LegOption, type OptionInput, send } from "./route.ts";

const tripApi = api.api.trips[":tripId"];

type Init = { headers: Record<string, string> };
type Action = {
  /** Which button runs it, to show it busy. */
  key: string;
  init: Init;
  request: (init: Init) => Promise<unknown>;
  /** Right after the server's answer: the toast, before a refetch takes the row away. */
  done?: (result: never) => void;
};

/**
 * What the To-dos, a Leg's details and a day offer to put things right in one tap. Each is one
 * request, all or nothing, and its toast has Undo.
 */
export function useTripFixes(tripId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { mutate, isPending, variables } = useMutation({
    mutationFn: ({ request, init }: Action) => request(init),
    onSuccess: (result, { done }) => done?.(result as never),
    onError: (error: Error) => toast.show({ message: error.message, icon: "error" }),
    onSettled: () => client.invalidateQueries({ queryKey: ["trip", tripId] }),
  });
  const param = { tripId };
  const run = <R>(key: string, request: (init: Init) => Promise<R>, done?: (result: R) => void) =>
    mutate({ key, request, done, init: { headers: { "Idempotency-Key": crypto.randomUUID() } } });
  /** Runs a bulk write; Undo gives the server back the changes it answered with. */
  const bulk = (key: string, message: string, request: (init: Init) => Promise<{ undo: string[] }>) =>
    run(key, request, ({ undo }) =>
      toast.undoable(message, () =>
        run("undo", (init) => send(tripApi.undo.$post({ param, json: { changes: undo } }, init))),
      ),
    );

  const setStatus = (
    option: { id: string; bookingStatus: LegOption["bookingStatus"] },
    to: LegOption["bookingStatus"],
    message?: string,
  ): void =>
    run(
      `status:${option.id}`,
      (init) =>
        send(
          tripApi["leg-options"][":id"].$patch(
            { param: { tripId, id: option.id }, json: { bookingStatus: to } },
            init,
          ),
        ),
      () =>
        message &&
        toast.undoable(message, () => setStatus({ id: option.id, bookingStatus: to }, option.bookingStatus)),
    );

  return {
    /** Whether the action with this key is under way. */
    busy: (key: string) => isPending && variables.key === key,
    /** Takes entries off their days: the Ideas of Visits stay, notes are deleted. */
    takeOff: (key: string, ids: string[], message: string) =>
      bulk(key, message, (init) => send(tripApi.entries.remove.$post({ param, json: { ids } }, init))),
    moveTo: (key: string, ids: string[], date: string, message: string) =>
      bulk(key, message, (init) => send(tripApi.entries.move.$post({ param, json: { ids, date } }, init))),
    setStopDates: (
      key: string,
      stops: { id: string; arriveDate?: string; departDate?: string }[],
      message: string,
    ) => bulk(key, message, (init) => send(tripApi.stops.dates.$put({ param, json: { stops } }, init))),
    /** Accepts Visits beyond the reach as a Day Trip from where you are. */
    acceptDayTrip: (key: string, ids: string[], fromDestinationId: string, message: string) =>
      bulk(key, message, (init) =>
        send(tripApi.entries["day-trip"].$post({ param, json: { ids, fromDestinationId } }, init)),
      ),
    /** `route` is "Seoul → Busan". */
    noBooking: (option: { id: string; bookingStatus: LegOption["bookingStatus"] }, route: string) =>
      setStatus(option, "noBooking", `${route}: no booking needed. The reminder is gone.`),
    bookAfterAll: (option: { id: string; bookingStatus: LegOption["bookingStatus"] }, route: string) =>
      setStatus(option, "planned", `${route} is back on the list.`),
    /**
     * "Go via Hiroshima": a Stopover on a Leg, whose `route` is "Onomichi → Kyoto". `isNew` is
     * false for a place it goes through already, which there is nothing to undo about.
     */
    goVia: (
      legId: string,
      place: { name: string; lat: number; lng: number },
      route: string,
      isNew: boolean,
      done?: () => void,
    ) =>
      run(
        `via:${place.name}`,
        (init) =>
          send(
            tripApi.legs[":id"].stopovers.$post(
              { param: { tripId, id: legId }, json: { name: place.name, lat: place.lat, lng: place.lng } },
              init,
            ),
          ),
        (stopover) => {
          done?.();
          if (!isNew) toast.show({ message: `${route} goes via ${stopover.name} already.`, icon: "check" });
          else
            toast.undoable(`${route} goes via ${stopover.name}.`, () =>
              run("undo", (init) =>
                send(
                  tripApi.legs[":id"].direct.$post(
                    { param: { tripId, id: legId }, json: { stopover: stopover.id } },
                    init,
                  ),
                ),
              ),
            );
        },
      ),
    /** Takes a Stopover off a Leg, and its Visits off their day. */
    goDirect: (
      legId: string,
      stopover: { key: string; name: string; visits: readonly unknown[] },
      route: string,
    ) => {
      const { length } = stopover.visits;
      const stay =
        length > 1
          ? ` The ${length} Visits stay as Ideas.`
          : length === 1
            ? " The Visit stays as an Idea."
            : "";
      bulk(`direct:${stopover.key}`, `${route} doesn't go via ${stopover.name} any more.${stay}`, (init) =>
        send(
          tripApi.legs[":id"].direct.$post(
            { param: { tripId, id: legId }, json: { stopover: stopover.key } },
            init,
          ),
        ),
      );
    },
    /** The first Leg Option of a Leg, or of one of its rides, by its mode alone. */
    travelBy: (
      legId: string,
      mode: NonNullable<OptionInput["mode"]>,
      route: string,
      ride?: OptionInput["ride"],
    ) =>
      run(
        `mode:${legId}:${mode}`,
        (init) =>
          send(
            tripApi.legs[":id"].options.$post(
              { param: { tripId, id: legId }, json: { mode, select: true, ride } },
              init,
            ),
          ),
        (option) =>
          toast.undoable(`${route} by ${mode}.`, () =>
            run("undo", (init) =>
              send(tripApi["leg-options"][":id"].$delete({ param: { tripId, id: option.id } }, init)),
            ),
          ),
      ),
    addLeg: (key: string, fromStopId: string | null, toStopId: string | null, route: string) =>
      run(
        key,
        (init) => send(tripApi.legs.$post({ param, json: { fromStopId, toStopId } }, init)),
        (leg) =>
          toast.undoable(`Leg ${route} added.`, () =>
            run("undo", (init) => send(tripApi.legs[":id"].$delete({ param: { tripId, id: leg.id } }, init))),
          ),
      ),
  };
}

export type TripFixes = ReturnType<typeof useTripFixes>;
