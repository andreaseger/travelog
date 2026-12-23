import { queryOptions, useQuery } from "@tanstack/react-query";
import type { ClientResponse, InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { TripGoneError } from "./queryClient.ts";

const tripApi = api.api.trips[":tripId"];

export type Overview = InferResponseType<typeof tripApi.$get, 200>;

/** Throws on non-2xx so TanStack Query treats it as an error (404 for unknown Trips). */
// oxlint-disable-next-line typescript/no-explicit-any
export async function ok<T>(res: ClientResponse<T, any, "json">): Promise<T> {
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { status: res.status });
  return res.json() as Promise<T>;
}

const said = (res: { clone: () => unknown }) =>
  (res.clone() as Response).json().then(
    (body: { error?: string }) => body.error,
    () => undefined,
  );

/** The compact Trip overview: Stops, Legs, Days, generated To-dos. No Ideas or Day Plan entries. */
export const overviewQuery = (tripId: string) =>
  queryOptions({
    queryKey: ["trip", tripId, "overview"],
    queryFn: async () => {
      const res = await tripApi.$get({ param: { tripId } });
      // Only our own server's word for it: a proxy in front may answer 404 while the server restarts.
      if (res.status === 404 && (await said(res)) === "Trip not found") throw new TripGoneError(tripId);
      return (await ok(res)) as Overview;
    },
  });

export function useOverview(tripId: string, enabled = true) {
  return useQuery({ ...overviewQuery(tripId), enabled });
}

export const tripsQuery = queryOptions({
  queryKey: ["trips"],
  queryFn: async () => ok(await api.api.trips.$get()),
});
