import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { configQuery } from "../lib/config.ts";
import { SchematicMap } from "./SchematicMap.tsx";
import type { MapViewProps } from "./types.ts";
import styles from "./Map.module.css";

const GoogleMap = lazy(() => import("./GoogleMap.tsx"));
const OpenMap = lazy(() => import("./OpenMap.tsx"));

type Renderer = "google" | "open" | "schematic";
/** Renderers that didn't start in this visit (a rejected Google key, no WebGL): not tried again. */
const failed = new Set<Renderer>();

/**
 * The map, behind our own interface. `/api/config` says what the server offers: Google when it has
 * a key, else the open map (OpenStreetMap), else the schematic one, which needs nothing and also
 * stands in when a renderer fails. Every map has a list next to it holding the same information,
 * so layouts treat the map as optional.
 */
export function MapView({ renderer = "auto", ...props }: MapViewProps & { renderer?: "auto" | "schematic" }) {
  const config = useQuery({ ...configQuery, enabled: renderer !== "schematic" });
  const [, setFailures] = useState(0);
  const onFail = (which: Renderer) => () => {
    failed.add(which);
    setFailures((n) => n + 1);
  };
  const loading = (
    <section aria-label={props.label} aria-busy="true" className={styles.map}>
      <span className={styles.loading}>Loading map…</span>
    </section>
  );
  if (renderer === "schematic") return <SchematicMap {...props} />;
  if (config.isPending) return loading;
  const googleKey = failed.has("google") ? null : config.data?.googleMapsApiKey;
  if (googleKey)
    return (
      <Suspense fallback={loading}>
        <GoogleMap apiKey={googleKey} onFail={onFail("google")} {...props} />
      </Suspense>
    );
  if (config.data?.openMap && !failed.has("open"))
    return (
      <Suspense fallback={loading}>
        <OpenMap onFail={onFail("open")} {...props} />
      </Suspense>
    );
  return <SchematicMap {...props} />;
}
