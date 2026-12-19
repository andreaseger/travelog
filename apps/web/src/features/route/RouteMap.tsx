import { useMemo } from "react";
import type { Overview } from "../../data/trip.ts";
import { legFlies } from "../../map/lineStyle.ts";
import { MapView } from "../../map/MapView.tsx";
import type { LatLng, LegLine, MapMarker } from "../../map/types.ts";
import type { StopPreview } from "./forms.tsx";
import type { RouteSelection } from "./RouteTimeline.tsx";
import { destinationName } from "./RouteTimeline.tsx";

/**
 * Stops as station markers and Legs as ink lines (booked solid, planned dashed, idea dotted,
 * flights as arcs). Legs to and from Home are left out: Home has no position yet.
 */
export function routeMapData(overview: Overview) {
  const position = (stopId: string | null) => {
    const stop = overview.stops.find((s) => s.id === stopId);
    const d = overview.destinations.find((x) => x.id === stop?.destinationId);
    return d && d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : null;
  };
  const markers: MapMarker[] = overview.stops.flatMap((stop) => {
    const at = position(stop.id);
    if (!at) return [];
    const code = String(stop.number).padStart(2, "0");
    return [
      {
        id: stop.id,
        kind: "stay" as const,
        position: at,
        stop: stop.number,
        label: `${code} ${destinationName(overview, stop.destinationId).name}`,
      },
    ];
  });
  const lines: LegLine[] = overview.legs.flatMap((leg) => {
    const a = position(leg.fromStopId);
    const b = position(leg.toStopId);
    if (!a || !b) return [];
    const status = leg.selected?.bookingStatus;
    return [
      {
        id: leg.id,
        kind: "leg" as const,
        status: status === "booked" ? "booked" : status === "planned" ? "planned" : "idea",
        flight: legFlies(leg),
        path: [a, b],
      },
    ];
  });
  return { markers, lines };
}

/**
 * Where a map of the Trip looks while nothing on it has a position: the given Destination, else
 * the first Stop's that has coordinates. Home has no position yet.
 */
export function mapFallback(overview: Overview, destinationId?: string | null): LatLng | null {
  const at = (id: string | null | undefined) => {
    const d = overview.destinations.find((x) => x.id === id);
    return d && d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : null;
  };
  const ids = [destinationId, ...overview.stops.map((s) => s.destinationId)];
  for (const id of ids) {
    const found = at(id);
    if (found) return found;
  }
  return null;
}

const PREVIEW_ID = "preview";

/**
 * The route on the map. A `preview` (the New Stop before it is saved) is pinned too, and the view
 * fits again so it and the route both show. `interactive={false}` is the small still map in the
 * phone's New Stop form.
 */
export function RouteMap({
  overview,
  selected = null,
  onSelect,
  preview = null,
  interactive = true,
  className,
}: {
  overview: Overview;
  selected?: RouteSelection;
  onSelect?: (selection: NonNullable<RouteSelection>) => void;
  preview?: StopPreview | null;
  interactive?: boolean;
  className?: string;
}) {
  const route = useMemo(() => routeMapData(overview), [overview]);
  const markers: MapMarker[] = preview
    ? [
        ...route.markers,
        { id: PREVIEW_ID, kind: "preview", position: preview.position, label: preview.label },
      ]
    : route.markers;
  const at = preview?.position;
  return (
    <MapView
      label={
        interactive
          ? `Map of the route of ${overview.trip.name}`
          : `Map: ${preview ? `${preview.label}, not saved yet, ` : ""}on the route of ${overview.trip.name}`
      }
      markers={markers}
      lines={route.lines}
      selectedId={selected?.id ?? null}
      onMarkerClick={(id) => id !== PREVIEW_ID && onSelect?.({ type: "stop", id })}
      fitKey={`${route.markers.length}|${at ? `${at.lat},${at.lng}` : ""}`}
      fallback={mapFallback(overview)}
      interactive={interactive}
      className={className}
    />
  );
}
