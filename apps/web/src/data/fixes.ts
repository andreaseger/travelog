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

  const addDayTrip = (id: string, date: string, destinationId: string, message?: string) =>
    run(
      `dayTrip:${date}:${destinationId}`,
      (init) =>
        send(
          tripApi.days[":date"]["day-trips"].$post(
            { param: { tripId, date }, json: { id, destinationId } },
            init,
          ),
        ),
      (trip) => message && toast.undoable(message, () => removeDayTrip(trip)),
    );
  const removeDayTrip = (trip: { id: string; date: string; destinationId: string }, message?: string): void =>
    run(
      `dayTrip:${trip.id}`,
      (init) => send(tripApi["day-trips"][":id"].$delete({ param: { tripId, id: trip.id } }, init)),
      () => message && toast.undoable(message, () => addDayTrip(trip.id, trip.date, trip.destinationId)),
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
    addDayTrip: (date: string, destinationId: string, message: string) =>
      addDayTrip(crypto.randomUUID(), date, destinationId, message),
    removeDayTrip,
    /** `route` is "Seoul → Busan". */
    noBooking: (option: { id: string; bookingStatus: LegOption["bookingStatus"] }, route: string) =>
      setStatus(option, "noBooking", `${route}: no booking needed. The reminder is gone.`),
    bookAfterAll: (option: { id: string; bookingStatus: LegOption["bookingStatus"] }, route: string) =>
      setStatus(option, "planned", `${route} is back on the list.`),
    /** The first Leg Option of a Leg, by its mode alone. */
    travelBy: (legId: string, mode: NonNullable<OptionInput["mode"]>, route: string) =>
      run(
        `mode:${legId}:${mode}`,
        (init) =>
          send(
            tripApi.legs[":id"].options.$post(
              { param: { tripId, id: legId }, json: { mode, select: true } },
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
