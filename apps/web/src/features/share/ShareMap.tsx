import { useMemo, useState } from "react";
import type { SharedDay, SharedTrip } from "../../data/share.ts";
import { MapView, type LatLng, type LegLine, type MapMarker } from "../../map/index.ts";
import { planMapData } from "../day/planMap.ts";
import { legOnMap, stopWhen } from "../route/legMap.ts";
import { todayIso } from "../TripFrame.tsx";
import styles from "./Share.module.css";

const located = (p: { lat: number | null; lng: number | null } | undefined): LatLng | null =>
  p && p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null;

/** Stops as numbered tiles and Legs in ink, as on the planner's Route map. Home has no position. */
export function sharedRouteMapData(trip: SharedTrip, today: string) {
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
        kind: "stop" as const,
        position: at,
        stop: stop.number,
        number: stop.number,
        label: d?.name ?? "",
        nights: stop.nights,
        when: stopWhen(trip.stops, stop.id, today),
      },
    ];
  });
  const lines: LegLine[] = [];
  const stopovers: MapMarker[] = [];
  for (const leg of trip.legs) {
    const a = located(destination(leg.fromStopId));
    const b = located(destination(leg.toStopId));
    if (!a || !b) continue;
    const drawn = legOnMap(leg, a, b, {
      today,
      arrives: trip.stops.find((s) => s.id === leg.toStopId)!.arriveDate,
    });
    lines.push(...drawn.lines);
    stopovers.push(...drawn.markers);
  }
  return { markers: [...stopovers, ...markers], lines };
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
  const today = todayIso(undefined);
  const { markers, lines } = useMemo(() => sharedRouteMapData(trip, today), [trip, today]);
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
  const { markers, lines } = planMapData(plan.items, stopAt, { past: plan.date < todayIso(undefined) });
  return <ShareMapFrame label={label} markers={markers} lines={lines} fitKey={plan.date} />;
}
