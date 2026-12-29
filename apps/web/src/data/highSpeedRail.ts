import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";
import shippedDate from "../map/high-speed-rail/high-speed-rail-date.json";
import shippedUrl from "../map/high-speed-rail/high-speed-rail.json?url";
import { send } from "./route.ts";

// The world's high-speed railways on the map: the app comes with them, and uses the server's own once
// somebody has had it fetch newer ones (decision 113). Both apps do the same.

const POLL_MS = 3000;

/** What the server has, and whether it is fetching; kept, so a map without a connection finds its lines. */
const highSpeedRailQuery = queryOptions({
  queryKey: ["high-speed-rail"],
  queryFn: () => send(api.api["high-speed-rail"].$get()),
  staleTime: 60 * 60_000,
});

const newerOnServer = (fetchedAt: string | null | undefined) =>
  fetchedAt && fetchedAt > shippedDate.fetchedAt ? fetchedAt : null;

/** The GeoJSON to draw. */
export function useHighSpeedRailUrl(enabled: boolean): string {
  const newer = newerOnServer(useQuery({ ...highSpeedRailQuery, enabled }).data?.fetchedAt);
  return newer ? `/api/high-speed-rail/lines?of=${encodeURIComponent(newer)}` : shippedUrl;
}

/** For Settings: how old the lines are, and fetching newer ones. */
export function useHighSpeedRail() {
  const client = useQueryClient();
  const toast = useToast();
  const status = useQuery({
    ...highSpeedRailQuery,
    // Somebody else may have started it, or it has ended since.
    staleTime: 0,
    refetchInterval: (query) => query.state.data?.updating && POLL_MS,
  }).data;
  const update = useMutation({
    mutationFn: () => send(api.api["high-speed-rail"].$post()),
    onSuccess: (data) => client.setQueryData(highSpeedRailQuery.queryKey, data),
    onError: (error: Error) => toast.show({ message: error.message }),
  });
  return {
    fetchedAt: newerOnServer(status?.fetchedAt) ?? shippedDate.fetchedAt,
    updating: update.isPending || !!status?.updating,
    problem: status?.problem ?? null,
    update: () => update.mutate(),
  };
}
