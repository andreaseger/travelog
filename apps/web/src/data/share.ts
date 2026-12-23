import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { ApiError, send } from "./route.ts";

// The read-only Share link view: no login, the token is the key. Private fields never arrive.

const shareApi = api.api.share[":token"];

export type SharedTrip = InferResponseType<typeof shareApi.$get, 200>;
export type SharedDay = InferResponseType<(typeof shareApi.days)[":date"]["$get"], 200>;
export type SharedItem = SharedDay["items"][number];

/** A revoked or unknown link is a 404: asking again won't help. */
const retry = (count: number, error: Error) =>
  !(error instanceof ApiError && error.status === 404) && count < 2;

export const sharedTripQuery = (token: string) =>
  queryOptions({
    queryKey: ["share", token],
    queryFn: () => send(shareApi.$get({ param: { token } })),
    retry,
  });

export const sharedDayQuery = (token: string, date: string) =>
  queryOptions({
    queryKey: ["share", token, "day", date],
    queryFn: () => send(shareApi.days[":date"].$get({ param: { token, date } })),
    retry,
  });

export const isGone = (error: Error | null) => error instanceof ApiError && error.status === 404;
