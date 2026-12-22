import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ClientResponse, InferRequestType, InferResponseType } from "hono/client";
import { useToast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";
import { overviewQuery, type Overview } from "./trip.ts";

const tripApi = api.api.trips[":tripId"];

export type LegDetail = InferResponseType<(typeof tripApi.legs)[":id"]["$get"], 200>;
export type LegOption = LegDetail["options"][number];
export type Segment = LegOption["segments"][number];
export type StopDetail = InferResponseType<(typeof tripApi.stops)[":id"]["$get"], 200>;
export type Stay = StopDetail["stays"][number];
export type Todos = InferResponseType<typeof tripApi.todos.$get, 200>;
export type ManualTodo = Todos["manual"][number];
export type GeneratedTodo = Todos["generated"][number];
export type TripSummary = InferResponseType<typeof api.api.trips.$get, 200>[number];

export type DestinationInput = InferRequestType<typeof tripApi.destinations.$post>["json"];
export type StopInput = InferRequestType<typeof tripApi.stops.$post>["json"];
export type StayInput = InferRequestType<(typeof tripApi.stops)[":id"]["stays"]["$post"]>["json"];
export type StayPatch = InferRequestType<(typeof tripApi.stays)[":id"]["$patch"]>["json"];
export type OptionInput = InferRequestType<(typeof tripApi.legs)[":id"]["options"]["$post"]>["json"];
export type OptionPatch = InferRequestType<(typeof tripApi)["leg-options"][":id"]["$patch"]>["json"];
export type BookingInput = InferRequestType<
  (typeof tripApi)["leg-options"][":id"]["booking"]["$put"]
>["json"];
export type SegmentInput = InferRequestType<
  (typeof tripApi)["leg-options"][":id"]["segments"]["$post"]
>["json"];
export type SegmentPatch = InferRequestType<(typeof tripApi.segments)[":id"]["$patch"]>["json"];
export type LegPatch = InferRequestType<(typeof tripApi.legs)[":id"]["$patch"]>["json"];
export type TodoInput = InferRequestType<typeof tripApi.todos.$post>["json"];
export type TodoPatch = InferRequestType<(typeof tripApi.todos)[":id"]["$patch"]>["json"];
export type TripInput = InferRequestType<typeof api.api.trips.$post>["json"];
export type TripPatch = InferRequestType<typeof tripApi.$patch>["json"];
export type BookingStatusValue = NonNullable<StayInput["bookingStatus"]>;
export type LegBookingStatusValue = NonNullable<OptionInput["bookingStatus"]>;
export type SegmentMode = NonNullable<OptionInput["mode"]>;

/** A failed request, with the server's own message ("The next Stop would have no nights left"). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type OkBody<R> =
  R extends ClientResponse<infer T, infer S, infer _F> ? (S extends SuccessStatus ? T : never) : never;
type SuccessStatus = 200 | 201 | 204;

/** The JSON body of a 2xx response; otherwise throws an ApiError with the server's message. */
// oxlint-disable-next-line typescript/no-explicit-any
export async function send<R extends ClientResponse<any, any, any>>(
  response: Promise<R>,
): Promise<OkBody<R>> {
  const res = await response;
  if (res.ok) return res.status === 204 ? (undefined as OkBody<R>) : ((await res.json()) as OkBody<R>);
  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body?.error) message = body.error;
  } catch {
    // Not JSON: keep the status.
  }
  throw new ApiError(res.status, message);
}

export const legQuery = (tripId: string, legId: string) =>
  queryOptions({
    queryKey: ["trip", tripId, "leg", legId],
    queryFn: () => send(tripApi.legs[":id"].$get({ param: { tripId, id: legId } })),
  });

export const stopQuery = (tripId: string, stopId: string) =>
  queryOptions({
    queryKey: ["trip", tripId, "stop", stopId],
    queryFn: () => send(tripApi.stops[":id"].$get({ param: { tripId, id: stopId } })),
  });

export const todosQuery = (tripId: string) =>
  queryOptions({
    queryKey: ["trip", tripId, "todos"],
    queryFn: () => send(tripApi.todos.$get({ param: { tripId } })),
  });

/**
 * Every change to the route as a mutation: errors become a toast with the server's message, and
 * everything under the Trip is refetched afterwards (the overview, Legs, Stops, To-dos, and the
 * other views, which may depend on the route too).
 */
export function useRouteMutations(tripId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const param = { tripId };
  const settle = () => queryClient.invalidateQueries({ queryKey: ["trip", tripId] });
  const onError = (error: Error) => toast.show({ message: error.message, icon: "error" });
  const useAction = <V, R>(run: (vars: V) => Promise<R>) =>
    useMutation({ mutationFn: run, onSettled: settle, onError });

  const overviewKey = overviewQuery(tripId).queryKey;

  return {
    patchTrip: useAction((json: TripPatch) => send(tripApi.$patch({ param, json }))),
    createDestination: useAction((json: DestinationInput) =>
      send(tripApi.destinations.$post({ param, json })),
    ),
    createStop: useAction((json: StopInput) => send(tripApi.stops.$post({ param, json }))),
    deleteStop: useAction((id: string) => send(tripApi.stops[":id"].$delete({ param: { tripId, id } }))),
    resizeStop: useAction(({ id, ...json }: { id: string; nights: number; mode: "shift" | "shorten" }) =>
      send(tripApi.stops[":id"].resize.$post({ param: { tripId, id }, json })),
    ),
    // Optimistic: the list shows the new order at once and goes back if the server refuses.
    reorderStops: useMutation({
      mutationFn: (ids: string[]) => send(tripApi.stops.order.$put({ param, json: { ids } })),
      onMutate: async (ids) => {
        await queryClient.cancelQueries({ queryKey: overviewKey });
        const before = queryClient.getQueryData<Overview>(overviewKey);
        if (before) queryClient.setQueryData(overviewKey, reorderOverview(before, ids));
        return { before };
      },
      onError: (error, _ids, context) => {
        if (context?.before) queryClient.setQueryData(overviewKey, context.before);
        onError(error);
      },
      onSettled: settle,
    }),
    createStay: useAction(({ stopId, ...json }: StayInput & { stopId: string }) =>
      send(tripApi.stops[":id"].stays.$post({ param: { tripId, id: stopId }, json })),
    ),
    updateStay: useAction(({ id, ...json }: StayPatch & { id: string }) =>
      send(tripApi.stays[":id"].$patch({ param: { tripId, id }, json })),
    ),
    deleteStay: useAction((id: string) => send(tripApi.stays[":id"].$delete({ param: { tripId, id } }))),
    createLeg: useAction((json: { id?: string; fromStopId: string | null; toStopId: string | null }) =>
      send(tripApi.legs.$post({ param, json })),
    ),
    updateLeg: useAction(({ id, ...json }: LegPatch & { id: string }) =>
      send(tripApi.legs[":id"].$patch({ param: { tripId, id }, json })),
    ),
    deleteLeg: useAction((id: string) => send(tripApi.legs[":id"].$delete({ param: { tripId, id } }))),
    createOption: useAction(({ legId, ...json }: OptionInput & { legId: string }) =>
      send(tripApi.legs[":id"].options.$post({ param: { tripId, id: legId }, json })),
    ),
    updateOption: useAction(({ id, ...json }: OptionPatch & { id: string }) =>
      send(tripApi["leg-options"][":id"].$patch({ param: { tripId, id }, json })),
    ),
    selectOption: useAction((id: string) =>
      send(tripApi["leg-options"][":id"].select.$post({ param: { tripId, id } })),
    ),
    deleteOption: useAction((id: string) =>
      send(tripApi["leg-options"][":id"].$delete({ param: { tripId, id } })),
    ),
    bookOption: useAction(({ id, ...json }: BookingInput & { id: string }) =>
      send(tripApi["leg-options"][":id"].booking.$put({ param: { tripId, id }, json })),
    ),
    createSegment: useAction(({ optionId, ...json }: SegmentInput & { optionId: string }) =>
      send(tripApi["leg-options"][":id"].segments.$post({ param: { tripId, id: optionId }, json })),
    ),
    updateSegment: useAction(({ id, ...json }: SegmentPatch & { id: string }) =>
      send(tripApi.segments[":id"].$patch({ param: { tripId, id }, json })),
    ),
    deleteSegment: useAction((id: string) =>
      send(tripApi.segments[":id"].$delete({ param: { tripId, id } })),
    ),
    createTodo: useAction((json: TodoInput) => send(tripApi.todos.$post({ param, json }))),
    updateTodo: useAction(({ id, ...json }: TodoPatch & { id: string }) =>
      send(tripApi.todos[":id"].$patch({ param: { tripId, id }, json })),
    ),
    deleteTodo: useAction((id: string) => send(tripApi.todos[":id"].$delete({ param: { tripId, id } }))),
  };
}

export type RouteMutations = ReturnType<typeof useRouteMutations>;

/**
 * Deletes a Destination and its notes; its Ideas stay. The server refuses while a Stop is there.
 * The Trip is refetched without waiting, so the page can leave the deleted Destination first.
 */
export function useDeleteDestination(tripId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: string) => send(tripApi.destinations[":id"].$delete({ param: { tripId, id } })),
    onError: (error: Error) => toast.show({ message: error.message, icon: "error" }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["trip", tripId] }),
  });
}

/** How far Ideas still count as near a Destination. The lists and the ring follow at once. */
export function useSetReach(tripId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { queryKey } = overviewQuery(tripId);
  return useMutation({
    mutationFn: ({ id, reachKm }: { id: string; reachKm: number }) =>
      send(tripApi.destinations[":id"].$patch({ param: { tripId, id }, json: { reachKm } })),
    onMutate: async ({ id, reachKm }) => {
      await queryClient.cancelQueries({ queryKey });
      const before = queryClient.getQueryData(queryKey);
      if (before)
        queryClient.setQueryData(queryKey, {
          ...before,
          destinations: before.destinations.map((d) => (d.id === id ? { ...d, reachKm } : d)),
        });
      return { before };
    },
    onError: (error: Error, _vars, context) => {
      if (context?.before) queryClient.setQueryData(queryKey, context.before);
      toast.show({ message: error.message, icon: "error" });
    },
    // The Conflicts depend on it.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

/** The overview with its Stops in a new order and renumbered, for the optimistic reorder. */
function reorderOverview(overview: Overview, ids: string[]): Overview {
  const byId = new Map(overview.stops.map((s) => [s.id, s]));
  const stops = ids.flatMap((id, index) => {
    const stop = byId.get(id);
    return stop ? [{ ...stop, number: index + 1 }] : [];
  });
  return stops.length === overview.stops.length ? { ...overview, stops } : overview;
}
