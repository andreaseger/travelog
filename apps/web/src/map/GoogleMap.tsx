/// <reference types="google.maps" />
import {
  APILoadingStatus,
  APIProvider,
  Map as GMap,
  Polyline,
  useApiLoadingStatus,
  useMap,
} from "@vis.gl/react-google-maps";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "../components/Button.tsx";
import { colour, type ColourMode, type Look } from "../design/tokens.ts";
import { useMapLayers } from "../lib/mapLayers.ts";
import { useLook } from "../lib/useMediaQuery.ts";
import { isLineSelected, lineStyle } from "./lineStyle.ts";
import { groupMarkers } from "./groupMarkers.ts";
import { labelSides } from "./labels.ts";
import { stackStops } from "./stackStops.ts";
import { MapLayers } from "./MapLayers.tsx";
import { MarkerView } from "./MarkerView.tsx";
import { arcLatLngs, cameraFor, fitPadding, type Bounds, type Point } from "./projection.ts";
import type { MapLine, MapMarker, MapViewProps } from "./types.ts";
import { useMapFit } from "./useMapFit.ts";
import { useMarkerClicks } from "./useMarkerClicks.ts";
import styles from "./Map.module.css";

/**
 * Greys only, Google's own place icons hidden: the trip is the darkest thing on it. Used without a map ID; a cloud style with the same values can replace it.
 */
function greyStyle(mode: ColourMode): google.maps.MapTypeStyle[] {
  const c = colour[mode];
  return [
    { elementType: "geometry", stylers: [{ color: c.land }] },
    { elementType: "labels.text.fill", stylers: [{ color: c.muted }] },
    { elementType: "labels.text.stroke", stylers: [{ color: c.land }] },
    { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
    { featureType: "poi", stylers: [{ visibility: "off" }] },
    { featureType: "poi.park", elementType: "geometry", stylers: [{ visibility: "on" }, { color: c.land }] },
    { featureType: "road", elementType: "geometry", stylers: [{ color: c.road }] },
    { featureType: "road.local", elementType: "geometry", stylers: [{ color: c.road }] },
    { featureType: "transit", elementType: "geometry", stylers: [{ color: c.road }] },
    { featureType: "water", elementType: "geometry", stylers: [{ color: c.sea }] },
  ];
}

type Fit = ReturnType<typeof useMapFit>;

/** The camera that fits `bounds` into the map's current size. */
function camera(bounds: Bounds, width: number, height: number, extra: MapViewProps["fitPadding"]) {
  return cameraFor(bounds, width, height, fitPadding(extra));
}

/**
 * The Google renderer behind `MapView`: loaded lazily, only when the server has a Maps key. The
 * map is created once its size and something to show are known, with its first centre and zoom
 * worked out from them, so it never opens on a default view.
 */
export default function GoogleMap({
  apiKey,
  onFail,
  ...props
}: MapViewProps & {
  apiKey: string;
  /** Google rejected the key, or its script didn't load. */ onFail: () => void;
}) {
  const look = useLook();
  const { transport } = useMapLayers();
  const fit = useMapFit(props);
  const frame = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Kept once known: a map hidden for a moment (zero size) stays mounted.
  const [start, setStart] = useState<ReturnType<typeof camera> | null>(null);
  if (!start && fit.bounds && size.width > 0 && size.height > 0)
    setStart(camera(fit.bounds, size.width, size.height, props.fitPadding));
  const interactive = props.interactive ?? true;
  return (
    <section
      ref={frame}
      // A map that only shows is one picture, named by its label.
      role={interactive ? undefined : "img"}
      aria-label={props.label}
      className={props.className ? `${styles.map} ${props.className}` : styles.map}
      data-renderer="google"
      {...fit.frameProps}
    >
      <APIProvider apiKey={apiKey}>
        <WatchKey onFail={onFail} />
        {start && (
          <GMap
            className={styles.google}
            defaultCenter={start.center}
            defaultZoom={start.zoom}
            styles={greyStyle(look.mode)}
            backgroundColor={colour[look.mode].land}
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
            {transport && <Transit />}
            <Lines lines={props.lines ?? []} selectedId={props.selectedId} look={look} />
            <HtmlMarkers {...props} />
            <Controls {...props} fit={fit} />
          </GMap>
        )}
      </APIProvider>
    </section>
  );
}

/** Google draws an error box over the map when the key is refused: another renderer takes over. */
function WatchKey({ onFail }: { onFail: () => void }) {
  const status = useApiLoadingStatus();
  const refused = status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED;
  const fail = useEffectEvent(onFail);
  useEffect(() => {
    if (refused) fail();
  }, [refused]);
  return null;
}

/** Google has its own lines, everywhere at once. */
function Transit() {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const layer = new google.maps.TransitLayer();
    layer.setMap(map);
    return () => layer.setMap(null);
  }, [map]);
  return null;
}

function Lines({
  lines,
  selectedId,
  look,
}: {
  lines: readonly MapLine[];
  selectedId?: string | null;
  look: Look;
}) {
  return lines.map((line) => {
    const style = lineStyle(line, look, isLineSelected(line, selectedId));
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
        icons={[
          {
            icon: symbol,
            offset: "0",
            repeat: `${dash + gap + (dash === 0 ? style.width : 0)}px`,
          },
        ]}
      />
    );
  });
}

/** Our own HTML markers in an OverlayView, so they look the same as on the schematic map. */
function HtmlMarkers({
  markers: all,
  lines,
  groupIdeas,
  onView,
  selectedId,
  hoveredId,
  onMarkerClick,
  onMarkerHover,
  interactive = true,
}: MapViewProps) {
  const map = useMap();
  const [zoom, setZoom] = useState<number | null>(null);
  // Google's zoom 0 shows the world 256 px wide.
  const grouped = groupIdeas && zoom !== null ? groupMarkers(all, zoom - 1, [selectedId, hoveredId]) : null;
  const markers = grouped?.markers ?? all;
  const labels = zoom === null ? null : labelSides(markers, zoom - 1, [selectedId, hoveredId], lines);
  const stacked = zoom === null ? null : stackStops(markers, zoom - 1, [selectedId, hoveredId]);
  const follow = useEffectEvent((target: google.maps.Map) => {
    setZoom(target.getZoom() ?? null);
    const [center, bounds] = [target.getCenter()?.toJSON(), target.getBounds()];
    if (center && bounds) {
      const { south, north } = bounds.toJSON();
      onView?.({ center, span: bounds.toSpan().lng(), south, north });
    }
  });
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("idle", () => follow(map));
    return () => listener.remove();
  }, [map]);
  const clickMarker = useMarkerClicks(onMarkerClick);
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
          label={labels?.get(marker.id)}
          stacked={stacked?.get(marker.id)}
          style={{ left: p.x, top: p.y }}
          onClick={(event) => {
            const members = grouped?.members.get(marker.id);
            if (members) map?.fitBounds(members);
            else clickMarker?.(marker.id, event);
          }}
          onHover={onMarkerHover && ((on) => onMarkerHover(on ? marker.id : null))}
        />
      );
    }),
    container,
  );
}

function Controls({ fit, fitPadding: extra, interactive = true }: MapViewProps & { fit: Fit }) {
  const map = useMap();
  // Each fit moves the camera, including the first one once the map exists: a no-op when the map
  // was created on that view, and a catch-up when the content changed while it was being created.
  const move = useEffectEvent(() => {
    const div = map?.getDiv();
    if (!map || !div || !fit.bounds || !div.clientWidth || !div.clientHeight) return;
    map.moveCamera(camera(fit.bounds, div.clientWidth, div.clientHeight, extra));
  });
  useEffect(() => move(), [map, fit.count]);
  const zoomBy = (delta: number) => map?.setZoom((map.getZoom() ?? 12) + delta);
  if (!interactive) return null;
  return (
    <div className={styles.controls}>
      <MapLayers mapStyle={false} />
      <IconButton icon="add" label="Zoom in" onClick={() => zoomBy(1)} />
      <IconButton icon="remove" label="Zoom out" onClick={() => zoomBy(-1)} />
      <IconButton icon="fit_screen" label="Fit to the map" onClick={fit.fitAgain} />
    </div>
  );
}
