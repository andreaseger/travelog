import { useMemo } from "react";
import type { Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { MapView } from "../../map/MapView.tsx";
import { type LatLng, type LegLine, type MapMarker, type MapViewProps } from "../../map/types.ts";
import { todayIso } from "../TripFrame.tsx";
import { ideaMarker } from "../stop/mapData.ts";
import { legOfMarker, legOnMap, stopWhen } from "./legMap.ts";
import type { StopPreview } from "./forms.tsx";
import type { RouteSelection } from "./RouteTimeline.tsx";
import { destinationName } from "./RouteTimeline.tsx";

/**
 * Stops as numbered tiles and Legs as ink lines (booked solid, planned dashed, idea dotted,
 * flights as arcs), through their Stopovers. Legs to and from Home are left out: Home has no position yet.
 */
export function routeMapData(overview: Overview, today: string) {
  const position = (stopId: string | null) => {
    const stop = overview.stops.find((s) => s.id === stopId);
    const d = overview.destinations.find((x) => x.id === stop?.destinationId);
    return d && d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : null;
  };
  const markers: MapMarker[] = overview.stops.flatMap((stop) => {
    const at = position(stop.id);
    if (!at) return [];
    const { name, local } = destinationName(overview, stop.destinationId);
    return [
      {
        id: stop.id,
        kind: "stop" as const,
        position: at,
        stop: stop.number,
        number: stop.number,
        label: name,
        local,
        nights: stop.nights,
        when: stopWhen(overview.stops, stop.id, today),
      },
    ];
  });
  const lines: LegLine[] = [];
  const stopovers: MapMarker[] = [];
  for (const leg of overview.legs) {
    const [a, b] = [position(leg.fromStopId), position(leg.toStopId)];
    if (!a || !b) continue;
    const drawn = legOnMap(leg, a, b, {
      today,
      arrives: overview.stops.find((s) => s.id === leg.toStopId)!.arriveDate,
    });
    lines.push(...drawn.lines);
    stopovers.push(...drawn.markers);
  }
  // The Stops last, so they lie over the Stopovers.
  return { markers: [...stopovers, ...markers], lines };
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
const none: readonly MapMarker[] = [];

/** The Trip's Ideas on the Route map, and what the Ideas view needs of that map. */
export type RouteIdeas = {
  ideas: readonly Idea[];
  /** The Ideas view is open: they are drawn in full and the map shows them all. */
  open: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  /** Drawn on top, such as the pin of a new Idea. */
  extra: readonly MapMarker[];
  /** Left out while its new place is being chosen. */
  movingId: string | null;
  /** Change it to show all of them again. */
  fitKey: string;
} & Pick<MapViewProps, "onMapClick" | "onView">;

/**
 * The route on the map, with the Trip's Ideas quietly below it. A `preview` (the New Stop before it
 * is saved) is pinned too, and the view fits again so it and the route both show.
 * `interactive={false}` is the small still map in the phone's New Stop form.
 */
export function RouteMap({
  overview,
  selected = null,
  onSelect,
  preview = null,
  ideas,
  interactive = true,
  className,
}: {
  overview: Overview;
  selected?: RouteSelection;
  onSelect?: (selection: NonNullable<RouteSelection>) => void;
  preview?: StopPreview | null;
  ideas?: RouteIdeas;
  interactive?: boolean;
  className?: string;
}) {
  const today = todayIso(overview);
  const route = useMemo(() => routeMapData(overview, today), [overview, today]);
  const list = ideas?.ideas;
  const strong = !!ideas?.open;
  const places = useMemo(
    () =>
      list?.flatMap(({ id, name, lat, lng, category, visited, visits }): MapMarker[] =>
        lat === null || lng === null
          ? []
          : [
              {
                id: ideaMarker(id),
                kind: strong ? "idea" : "ideaDot",
                position: { lat, lng },
                label: name,
                icon: ideaCategoryIcons[category],
                when: visited && !visits.length ? "past" : undefined,
              },
            ],
      ) ?? none,
    [list, strong],
  );
  const picked = ideas?.selectedId ? ideaMarker(ideas.selectedId) : null;
  const moving = ideas?.movingId ? ideaMarker(ideas.movingId) : null;
  const at = preview?.position;
  const markers: MapMarker[] = [
    ...places
      .filter((m) => m.id !== moving)
      .map((m) => (m.id === picked ? { ...m, kind: "idea" as const } : m)),
    ...route.markers,
    ...(preview
      ? [{ id: PREVIEW_ID, kind: "preview" as const, position: preview.position, label: preview.label }]
      : []),
    ...(ideas?.extra ?? none),
  ];
  // The route says what to look at, except in the Ideas view and while there is no route.
  const all = strong || !route.markers.length;
  const fitTo = all && !preview ? undefined : [...route.markers.map((m) => m.id), PREVIEW_ID];
  return (
    <MapView
      label={
        interactive
          ? `Map of the route of ${overview.trip.name}`
          : `Map: ${preview ? `${preview.label}, not saved yet, ` : ""}on the route of ${overview.trip.name}`
      }
      markers={markers}
      lines={route.lines}
      selectedId={picked ?? selected?.id ?? null}
      hoveredId={ideas?.hoveredId ? ideaMarker(ideas.hoveredId) : null}
      onMarkerHover={(id) => ideas?.onHover(ideaOf(id))}
      onMarkerClick={(id) => {
        const idea = ideaOf(id);
        if (idea) ideas?.onSelect(idea);
        else if (legOfMarker(id)) onSelect?.({ type: "leg", id: legOfMarker(id)! });
        else if (route.markers.some((m) => m.id === id)) onSelect?.({ type: "stop", id });
      }}
      onMapClick={ideas?.onMapClick}
      onView={ideas?.onView}
      groupIdeas
      fitTo={fitTo}
      fitKey={`${route.markers.length}|${at ? `${at.lat},${at.lng}` : ""}|${all ? `all ${places.length > 0} ${ideas?.fitKey}` : ""}`}
      fallback={mapFallback(overview) ?? "world"}
      interactive={interactive}
      className={className}
    />
  );
}

const ideaOf = (marker: string | null) =>
  marker?.startsWith(ideaMarker("")) ? marker.slice(ideaMarker("").length) : null;
