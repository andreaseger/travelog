/// <reference types="google.maps" />
import { APIProvider, Map as GMap, Polyline, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "../components/Button.tsx";
import { mapStyle, type ColourMode } from "../design/tokens.ts";
import { useColourMode } from "../lib/useMediaQuery.ts";
import { lineStyle } from "./lineStyle.ts";
import { MarkerView } from "./MarkerView.tsx";
import { arcLatLngs, boundsOf, fitPadding, pointsOf, type Point } from "./projection.ts";
import type { MapLine, MapMarker, MapViewProps } from "./types.ts";
import styles from "./Map.module.css";

/**
 * Greys only, pale water and parks, Google's own place icons hidden: only Travelog's lines and
 * markers carry colour. Used without a map ID; a cloud style with the same values can replace it.
 */
function greyStyle(mode: ColourMode): google.maps.MapTypeStyle[] {
  const c = mapStyle[mode];
  return [
    { elementType: "geometry", stylers: [{ color: c.ground }] },
    { elementType: "labels.text.fill", stylers: [{ color: c.label }] },
    { elementType: "labels.text.stroke", stylers: [{ color: c.ground }] },
    { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
    { featureType: "poi", stylers: [{ visibility: "off" }] },
    { featureType: "poi.park", elementType: "geometry", stylers: [{ visibility: "on" }, { color: c.park }] },
    { featureType: "road", elementType: "geometry", stylers: [{ color: c.road }] },
    { featureType: "road.local", elementType: "geometry", stylers: [{ color: c.minorRoad }] },
    { featureType: "transit", elementType: "geometry", stylers: [{ color: c.minorRoad }] },
    { featureType: "water", elementType: "geometry", stylers: [{ color: c.water }] },
  ];
}

/** The Google renderer behind `MapView`: loaded lazily, only when the server has a Maps key. */
export default function GoogleMap({ apiKey, ...props }: MapViewProps & { apiKey: string }) {
  const mode = useColourMode();
  const bounds = cityBounds(pointsOf(props.markers, props.lines ?? [], props.fitTo)) ?? {
    north: 1,
    south: -1,
    east: 1,
    west: -1,
  };
  const interactive = props.interactive ?? true;
  return (
    <section
      // A map that only shows is one picture, named by its label.
      role={interactive ? undefined : "img"}
      aria-label={props.label}
      className={props.className ? `${styles.map} ${props.className}` : styles.map}
      data-renderer="google"
    >
      <APIProvider apiKey={apiKey}>
        <GMap
          className={styles.google}
          defaultBounds={{ ...bounds, padding: fitPadding(props.fitPadding) }}
          styles={greyStyle(mode)}
          backgroundColor={mapStyle[mode].ground}
          disableDefaultUI
          clickableIcons={false}
          gestureHandling={interactive ? "greedy" : "none"}
          keyboardShortcuts={interactive}
          draggableCursor={props.onMapClick ? "crosshair" : undefined}
          onClick={(event) => {
            const at = event.detail.latLng;
            if (at && props.onMapClick) props.onMapClick(at);
          }}
        >
          <Lines lines={props.lines ?? []} selectedId={props.selectedId} mode={mode} />
          <HtmlMarkers {...props} />
          <Controls {...props} />
        </GMap>
      </APIProvider>
    </section>
  );
}

function Lines({
  lines,
  selectedId,
  mode,
}: {
  lines: readonly MapLine[];
  selectedId?: string | null;
  mode: ColourMode;
}) {
  return lines.map((line) => {
    const style = lineStyle(line, mode, line.id === selectedId);
    const path =
      line.kind === "leg" && line.flight && line.path.length >= 2
        ? arcLatLngs(line.path[0]!, line.path.at(-1)!)
        : line.path;
    if (!style.dash) {
      return (
        <Polyline
          key={line.id}
          path={path}
          strokeColor={style.colour}
          strokeWeight={style.width}
          strokeOpacity={1}
        />
      );
    }
    const [dash, gap] = style.dash;
    const symbol: google.maps.Symbol =
      dash === 0
        ? {
            path: google.maps.SymbolPath.CIRCLE,
            scale: style.width / 2,
            fillColor: style.colour,
            fillOpacity: 1,
            strokeOpacity: 0,
          }
        : {
            path: "M 0,-1 0,1",
            scale: dash / 2,
            strokeColor: style.colour,
            strokeOpacity: 1,
            strokeWeight: style.width,
          };
    return (
      <Polyline
        key={line.id}
        path={path}
        strokeOpacity={0}
        icons={[{ icon: symbol, offset: "0", repeat: `${dash + gap + (dash === 0 ? style.width : 0)}px` }]}
      />
    );
  });
}

/** Our own HTML markers in an OverlayView, so they look the same as on the schematic map. */
function HtmlMarkers({
  markers,
  selectedId,
  hoveredId,
  onMarkerClick,
  onMarkerHover,
  interactive = true,
}: MapViewProps) {
  const map = useMap();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const layer = useRef<google.maps.OverlayView | null>(null);
  const place = useEffectEvent((projection: google.maps.MapCanvasProjection) => {
    const next: Record<string, Point> = {};
    for (const marker of markers) {
      const p = projection.fromLatLngToDivPixel(marker.position);
      if (p) next[marker.id] = { x: p.x, y: p.y };
    }
    setPositions(next);
  });

  useEffect(() => {
    if (!map) return;
    const div = document.createElement("div");
    google.maps.OverlayView.preventMapHitsAndGesturesFrom(div);
    class Layer extends google.maps.OverlayView {
      override onAdd() {
        this.getPanes()?.overlayMouseTarget.appendChild(div);
      }
      override draw() {
        const projection = this.getProjection();
        if (projection) place(projection);
      }
      override onRemove() {
        div.remove();
      }
    }
    const overlay = new Layer();
    overlay.setMap(map);
    layer.current = overlay;
    setContainer(div);
    return () => {
      overlay.setMap(null);
      layer.current = null;
    };
  }, [map]);

  useEffect(() => layer.current?.draw(), [markers]);
  useEffect(() => {
    if (container) container.inert = !interactive;
  }, [container, interactive]);

  if (!container) return null;
  return createPortal(
    markers.map((marker: MapMarker) => {
      const p = positions[marker.id];
      if (!p) return null;
      return (
        <MarkerView
          key={marker.id}
          marker={marker}
          selected={marker.id === selectedId}
          hovered={marker.id === hoveredId}
          style={{ left: p.x, top: p.y }}
          onClick={onMarkerClick && (() => onMarkerClick(marker.id))}
          onHover={onMarkerHover && ((on) => onMarkerHover(on ? marker.id : null))}
        />
      );
    }),
    container,
  );
}

/** The bounds of `points`, at least a city wide: one marker alone is not shown at street level. */
function cityBounds(points: Parameters<typeof boundsOf>[0]) {
  const bounds = boundsOf(points);
  if (!bounds) return null;
  const lat = Math.max(0, 0.1 - (bounds.north - bounds.south)) / 2;
  const lng = Math.max(0, 0.1 - (bounds.east - bounds.west)) / 2;
  return {
    north: bounds.north + lat,
    south: bounds.south - lat,
    east: bounds.east + lng,
    west: bounds.west - lng,
  };
}

function Controls({ markers, lines, fitTo, fitKey, fitPadding: extra, interactive = true }: MapViewProps) {
  const map = useMap();
  const fit = useEffectEvent(() => {
    const bounds = cityBounds(pointsOf(markers, lines ?? [], fitTo));
    if (map && bounds) map.fitBounds(bounds, fitPadding(extra));
  });
  const first = useRef(true);
  useEffect(() => {
    // defaultBounds handles the first fit.
    if (first.current) {
      first.current = false;
      return;
    }
    fit();
  }, [fitKey]);
  const zoomBy = (delta: number) => map?.setZoom((map.getZoom() ?? 12) + delta);
  if (!interactive) return null;
  return (
    <div className={styles.controls}>
      <IconButton icon="add" label="Zoom in" onClick={() => zoomBy(1)} />
      <IconButton icon="remove" label="Zoom out" onClick={() => zoomBy(-1)} />
      <IconButton icon="fit_screen" label="Fit to the map" onClick={() => fit()} />
    </div>
  );
}
