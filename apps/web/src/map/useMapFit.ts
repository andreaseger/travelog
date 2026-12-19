import { useState, type KeyboardEvent } from "react";
import { pointsOf, viewBounds, type Bounds } from "./projection.ts";
import type { MapViewProps } from "./types.ts";

type Fit = {
  /** What the map was last fitted to; null until there is anything to show. */
  bounds: Bounds | null;
  key: string;
  fitKey: MapViewProps["fitKey"];
  /** False while `bounds` is only the fallback. */
  content: boolean;
  /** The user has panned, zoomed or clicked the map since the last fit. */
  moved: boolean;
  /** Goes up on every fit, so a renderer knows when to move its camera. */
  count: number;
};

const boundsKey = (b: Bounds) => [b.north, b.south, b.east, b.west].map((n) => n.toFixed(5)).join(",");

/** Keys that move the camera on either renderer. */
const CAMERA_KEYS = /^(Arrow|Page|Home$|End$|\+$|-$|=$)/;

/**
 * Which bounds a map shows, shared by both renderers. The first view comes from the content, or
 * `fallback` when nothing has a position. The map fits again when `fitKey` changes, when the
 * content's bounds change before the user has touched the map, and when content arrives on a map
 * that only showed the fallback. A refresh that moves nothing, or one while the user is panning,
 * keeps the view.
 */
export function useMapFit({
  markers,
  lines = [],
  fitTo,
  fitKey,
  fallback,
}: Pick<MapViewProps, "markers" | "lines" | "fitTo" | "fitKey" | "fallback">) {
  const fitPoints = pointsOf(markers, lines, fitTo);
  const points = fitPoints.length > 0 ? fitPoints : pointsOf(markers, lines);
  const target = viewBounds(points, fallback);
  const key = target ? boundsKey(target) : "";
  const content = points.length > 0;
  const [fit, setFit] = useState<Fit>(() => ({
    bounds: target,
    key,
    fitKey,
    content,
    moved: false,
    count: 0,
  }));
  const fitted = (count: number): Fit => ({ bounds: target, key, fitKey, content, moved: false, count });

  if (fit.fitKey !== fitKey) setFit(target ? fitted(fit.count + 1) : { ...fit, fitKey, moved: false });
  else if (target && key !== fit.key && (!fit.moved || !fit.content)) setFit(fitted(fit.count + 1));

  const touched = () => setFit((f) => (f.moved ? f : { ...f, moved: true }));
  return {
    bounds: fit.bounds,
    count: fit.count,
    /** The "Fit to the map" button. */
    fitAgain: () => {
      if (target) setFit((f) => fitted(f.count + 1));
    },
    /** Spread on the map's frame: any press, wheel or camera key there counts as the user's own view. */
    frameProps: {
      onPointerDownCapture: touched,
      onWheelCapture: touched,
      onKeyDownCapture: (event: KeyboardEvent) => {
        if (CAMERA_KEYS.test(event.key)) touched();
      },
    },
  };
}
