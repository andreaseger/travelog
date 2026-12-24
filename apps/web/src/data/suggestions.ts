import { useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "../lib/api.ts";
import { useAppConfig } from "../lib/config.ts";
import { ApiError, send } from "./route.ts";

// Suggested Ideas: what Wikivoyage lists in a Destination. Our server reads and keeps the pages, which
// takes it a while the first time (ADR 0005). Under "live": the offline copy has the Ideas made of them,
// with all that was said, not a whole travel guide.

const suggestionsApi = api.api.trips[":tripId"].destinations[":id"].suggestions;
export type Suggestions = NonNullable<InferResponseType<typeof suggestionsApi.$get, 200>["found"]>;
export type Suggestion = Suggestions["suggestions"][number];

const STILL_ASKING = 202;
/** Each answer takes the server up to 6 s: some minutes, for a big city while the guide wants a pause. */
const ASK_AGAIN_TIMES = 30;

/** `page` is one picked from `others`. Pending while the server is still asking; `failureCount` says so. */
export function useSuggestions(tripId: string, destinationId: string, page?: string) {
  return useQuery({
    queryKey: ["live", "suggestions", tripId, destinationId, page ?? ""],
    queryFn: async () => {
      const { found } = await send(
        suggestionsApi.$get({ param: { tripId, id: destinationId }, query: { page } }),
      );
      if (!found)
        throw new ApiError(STILL_ASKING, "Wikivoyage is slow to answer. Try again in a few minutes.");
      return found;
    },
    staleTime: 60 * 60_000,
    retry: (count, error) =>
      error instanceof ApiError && error.status === STILL_ASKING && count < ASK_AGAIN_TIMES,
    retryDelay: 1000,
  });
}

/** Whether the server can ask the guide at all. */
export const useSuggestionsEnabled = () => useAppConfig().data?.suggestionsEnabled ?? false;
