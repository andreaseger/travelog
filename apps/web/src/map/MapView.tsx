import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { configQuery } from "../lib/config.ts";
import { SchematicMap } from "./SchematicMap.tsx";
import type { MapViewProps } from "./types.ts";
import styles from "./Map.module.css";

const GoogleMap = lazy(() => import("./GoogleMap.tsx"));

/** The browser Maps key from the public runtime config, or null when the server has none. */
export function useMapsKey({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...configQuery, enabled, select: (config) => config.googleMapsApiKey });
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
