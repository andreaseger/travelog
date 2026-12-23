import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { ApiError, send } from "./route.ts";

// The subway and tram lines around a Destination, for the map layer "Public transport" (ADR 0005).
// Our server has them, or gets them from OpenStreetMap the first time, which can take a minute.

const linesApi = api.api.trips[":tripId"].destinations[":id"]["transit-lines"];
export type TransitLine = NonNullable<InferResponseType<typeof linesApi.$get, 200>["lines"]>[number];

const STILL_ASKING = 202;
const ASK_AGAIN_MS = 3000;
/** The source has 75 s to answer, and a request for another city may be before this one. */
const ASK_AGAIN_TIMES = 20;

/** Pending while the server is still asking. Kept offline like everything else. */
export const transitLinesQuery = (tripId: string, destinationId: string) =>
  queryOptions({
    // Not under the Trip's key: nothing that changes in the Trip changes them.
    queryKey: ["transit-lines", tripId, destinationId],
    queryFn: async () => {
      const { lines } = await send(linesApi.$get({ param: { tripId, id: destinationId } }));
      if (!lines) throw new ApiError(STILL_ASKING, "The lines are still being fetched");
      return lines;
    },
    staleTime: 24 * 60 * 60_000,
    retry: (count, error) =>
      error instanceof ApiError && error.status === STILL_ASKING && count < ASK_AGAIN_TIMES,
    retryDelay: ASK_AGAIN_MS,
  });
