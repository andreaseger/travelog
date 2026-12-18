import { queryOptions, useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "./api.ts";

export type AppConfig = InferResponseType<typeof api.api.config.$get, 200>;

/** The public runtime config: browser Maps key, whether place search is on, the MCP URL. */
export const configQuery = queryOptions({
  queryKey: ["config"],
  queryFn: async (): Promise<AppConfig> => {
    const response = await api.api.config.$get();
    if (!response.ok) throw new Error(`GET /api/config: ${response.status}`);
    return response.json();
  },
  staleTime: Infinity,
  retry: false,
});

export function useAppConfig({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...configQuery, enabled });
}

/**
 * The version the server runs, e.g. 2026.12.3 and its commit. Under "live" so it is never persisted:
 * after a deploy it must show the new version, and offline it shows nothing rather than an old one.
 */
export function useServerVersion() {
  return useQuery({
    queryKey: ["live", "version"],
    queryFn: async () => {
      const response = await api.api.health.$get();
      if (!response.ok) throw new Error(`GET /api/health: ${response.status}`);
      const { version, revision } = await response.json();
      return { version, revision };
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}
