import { useMemo, useState } from "react";
import type { SharedDay, SharedTrip } from "../../data/share.ts";
import { MapView, type LatLng, type LegLine, type MapMarker } from "../../map/index.ts";
import { legFlies } from "../../map/lineStyle.ts";
import { planMapData } from "../day/planMap.ts";
import styles from "./Share.module.css";

const located = (p: { lat: number | null; lng: number | null } | undefined): LatLng | null =>
  p && p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null;

/** Stops as station markers and Legs in ink, as on the planner's Route map. Home has no position. */
export function sharedRouteMapData(trip: SharedTrip) {
  const destination = (stopId: string | null) => {
    const stop = trip.stops.find((s) => s.id === stopId);
    return trip.destinations.find((d) => d.id === stop?.destinationId);
  };
  const markers: MapMarker[] = trip.stops.flatMap((stop) => {
    const d = destination(stop.id);
    const at = located(d);
    if (!at) return [];
    return [
      {
        id: stop.id,
        kind: "stay" as const,
        position: at,
        stop: stop.number,
        label: `${String(stop.number).padStart(2, "0")} ${d?.name ?? ""}`,
      },
    ];
  });
  const lines: LegLine[] = trip.legs.flatMap((leg) => {
    const a = located(destination(leg.fromStopId));
    const b = located(destination(leg.toStopId));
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

/** The map beside a Share link's list; a marker shows its name when tapped. */
function ShareMapFrame({
  label,
  markers,
  lines,
  fitKey,
}: Pick<Parameters<typeof MapView>[0], "label" | "markers" | "lines" | "fitKey">) {
  const [selected, setSelected] = useState<string | null>(null);
  if (markers.length === 0) return null;
  return (
    <div className={styles.map}>
      <MapView
        label={label}
        markers={markers}
        lines={lines}
        fitKey={fitKey}
        selectedId={selected}
        onMarkerClick={(id) => setSelected((current) => (current === id ? null : id))}
      />
    </div>
  );
}

export function SharedRouteMap({ trip }: { trip: SharedTrip }) {
  const { markers, lines } = useMemo(() => sharedRouteMapData(trip), [trip]);
  return (
    <ShareMapFrame
      label={`Map of the route of ${trip.trip.name}`}
      markers={markers}
      lines={lines}
      fitKey={markers.length}
    />
  );
}

/** The day's Visits numbered in order, the Stays and the Hops between them. */
export function SharedDayMap({
  plan,
  label,
  stopAt,
}: {
  plan: SharedDay;
  label: string;
  stopAt: (index: number) => number | undefined;
}) {
  const { markers, lines } = planMapData(plan.items, stopAt);
  return <ShareMapFrame label={label} markers={markers} lines={lines} fitKey={plan.date} />;
}
