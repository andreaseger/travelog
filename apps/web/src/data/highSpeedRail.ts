import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";
import { send } from "./route.ts";

// The world's high-speed railways on the map, from the server (decision 113). Their date is in the address,
// so the browser keeps the file until there is a newer one.

const POLL_MS = 3000;

/** What the server has, and whether it is fetching; kept, so a map without a connection finds its lines. */
const highSpeedRailQuery = queryOptions({
  queryKey: ["high-speed-rail"],
  queryFn: () => send(api.api["high-speed-rail"].$get()),
  staleTime: 60 * 60_000,
});

/** Where the GeoJSON to draw is; undefined until the server has said how old it is. */
export function useHighSpeedRailUrl(enabled: boolean): string | undefined {
  const fetchedAt = useQuery({ ...highSpeedRailQuery, enabled }).data?.fetchedAt;
  return fetchedAt && `/api/high-speed-rail/lines?of=${encodeURIComponent(fetchedAt)}`;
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
    fetchedAt: status?.fetchedAt,
    updating: update.isPending || !!status?.updating,
    problem: status?.problem ?? null,
    update: () => update.mutate(),
  };
}
