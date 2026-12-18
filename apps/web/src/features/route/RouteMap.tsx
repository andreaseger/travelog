import { useMemo } from "react";
import type { Overview } from "../../data/trip.ts";
import { legFlies } from "../../map/lineStyle.ts";
import { MapView } from "../../map/MapView.tsx";
import type { LegLine, MapMarker } from "../../map/types.ts";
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

export function RouteMap({
  overview,
  selected,
  onSelect,
}: {
  overview: Overview;
  selected: RouteSelection;
  onSelect: (selection: NonNullable<RouteSelection>) => void;
}) {
  const { markers, lines } = useMemo(() => routeMapData(overview), [overview]);
  return (
    <MapView
      label={`Map of the route of ${overview.trip.name}`}
      markers={markers}
      lines={lines}
      selectedId={selected?.id ?? null}
      onMarkerClick={(id) => onSelect({ type: "stop", id })}
      fitKey={markers.length}
    />
  );
}
