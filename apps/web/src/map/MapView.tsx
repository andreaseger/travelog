import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { api } from "../lib/api.ts";
import { SchematicMap } from "./SchematicMap.tsx";
import type { MapViewProps } from "./types.ts";
import styles from "./Map.module.css";

const GoogleMap = lazy(() => import("./GoogleMap.tsx"));

/** The public runtime config: the browser Maps key, or null when the server has none. */
export function useMapsKey({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: ["config"],
    queryFn: async () => {
      const response = await api.api.config.$get();
      if (!response.ok) throw new Error(`GET /api/config: ${response.status}`);
      return (await response.json()).googleMapsApiKey;
    },
    staleTime: Infinity,
    retry: false,
  });
}

/**
 * The map, behind our own interface. Uses Google when `/api/config` has a key and the schematic
 * map otherwise (or when `renderer="schematic"`). Every map has a list next to it holding the
 * same information, so layouts treat the map as optional.
 */
export function MapView({ renderer = "auto", ...props }: MapViewProps & { renderer?: "auto" | "schematic" }) {
  const key = useMapsKey({ enabled: renderer !== "schematic" });
  if (renderer === "schematic" || key.isError || (key.isSuccess && !key.data))
    return <SchematicMap {...props} />;
  const loading = (
    <section aria-label={props.label} aria-busy="true" className={styles.map}>
      <span className={styles.loading}>Loading map…</span>
    </section>
  );
  if (!key.data) return loading;
  return (
    <Suspense fallback={loading}>
      <GoogleMap apiKey={key.data} {...props} />
    </Suspense>
  );
}
