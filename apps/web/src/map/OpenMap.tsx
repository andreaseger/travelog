import { Map as MapLibre, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "../components/Button.tsx";
import { useHighSpeedRailUrl } from "../data/highSpeedRail.ts";
import { mapColour } from "../design/tokens.ts";
import { useMapLayers } from "../lib/mapLayers.ts";
import { useLook } from "../lib/useMediaQuery.ts";
import { controlsBox } from "./controlsBox.ts";
import { groupMarkers, zoomStep } from "./groupMarkers.ts";
import { labelSides } from "./labels.ts";
import { stackStops } from "./stackStops.ts";
import { MapLayers } from "./MapLayers.tsx";
import { MarkerView } from "./MarkerView.tsx";
import { openStyle } from "./openStyle.ts";
import { fitPadding, fitProjection, type Bounds } from "./projection.ts";
import type { LatLng, MapViewProps } from "./types.ts";
import { useMapFit } from "./useMapFit.ts";
import { useMarkerClicks } from "./useMarkerClicks.ts";
import { useTransitLayer } from "./useTransitLayer.ts";
import styles from "./Map.module.css";

setWorkerUrl(workerUrl);

/** MapLibre's zoom 0 shows the world 512 px wide. */
const WORLD_PX = 512;
const MAX_FIT_ZOOM = 17;

function cameraOn(bounds: Bounds, element: HTMLElement, extra: MapViewProps["fitPadding"]) {
  const { clientWidth: width, clientHeight: height } = element;
  const { scale, unproject } = fitProjection(bounds, width, height, fitPadding(extra));
  const center = unproject({ x: width / 2, y: height / 2 });
  return { center, zoom: Math.max(0, Math.min(MAX_FIT_ZOOM, Math.log2(scale / WORLD_PX))) };
}

/**
 * The open renderer behind `MapView`: OpenStreetMap through OpenFreeMap's tiles, drawn by MapLibre
 * in our greys, no key needed. `onFail` runs when the browser can't draw it (no WebGL).
 */
export default function OpenMap({ onFail, ...props }: MapViewProps & { onFail: () => void }) {
  const { lines = [], selectedId, hoveredId, onMarkerClick, onMarkerHover, onMapClick } = props;
  const interactive = props.interactive ?? true;
  const layers = useMapLayers();
  const look = { ...useLook(), style: layers.style };
  const ground = mapColour(look);
  const transit = useTransitLayer(props.city, layers.transport, look);
  const highSpeedUrl = useHighSpeedRailUrl(layers.transport);
  const clickMarker = useMarkerClicks(onMarkerClick);
  const fit = useMapFit(props);
  const frame = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const spots = useRef(new Map<string, HTMLDivElement>());
  const [map, setMap] = useState<MapLibre | null>(null);
  const [sized, setSized] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  /** What the names are placed for: the exact zoom, and where the buttons are. */
  const [view, setView] = useState<{ step: number; taken: [LatLng, LatLng][] } | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const grouped =
    props.groupIdeas && step !== null ? groupMarkers(props.markers, step, [selectedId, hoveredId]) : null;
  const markers = grouped?.markers ?? props.markers;
  const kept = [selectedId, hoveredId];
  const labels = view && labelSides(markers, view.step, kept, lines, view.taken);
  const stacked = view && stackStops(markers, view.step, kept);

  // Screens pass new arrays on every render: compared as text, only a real change touches the map.
  const style = JSON.stringify(
    openStyle(
      look,
      lines,
      selectedId,
      props.markers.filter((m) => m.kind === "stop" || m.kind === "stopover").map((m) => m.label),
      { transport: layers.transport, transitUrl: transit.url, highSpeedUrl },
    ),
  );

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSized(element.clientWidth > 0 && element.clientHeight > 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const place = useEffectEvent((target: MapLibre) => {
    for (const marker of markers) {
      const spot = spots.current.get(marker.id);
      if (!spot) continue;
      const { x, y } = target.project(marker.position);
      spot.style.left = `${x}px`;
      spot.style.top = `${y}px`;
    }
  });
  const click = useEffectEvent((at: { lat: number; lng: number }) => onMapClick?.(at));
  const follow = useEffectEvent((target: MapLibre) => {
    const { lat, lng } = target.getCenter();
    const bounds = target.getBounds();
    props.onView?.({
      center: { lat, lng },
      span: bounds.getEast() - bounds.getWest(),
      south: bounds.getSouth(),
      north: bounds.getNorth(),
    });
  });
  const create = useEffectEvent((container: HTMLDivElement) => {
    try {
      return new MapLibre({
        container,
        style: JSON.parse(style) as StyleSpecification,
        ...cameraOn(fit.bounds!, container, props.fitPadding),
        interactive,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: false,
        fadeDuration: 0,
      });
    } catch (error) {
      console.error("The open map didn't start:", error);
      onFail();
      return null;
    }
  });

  // Created once its size and something to show are known, so it never opens on a default view; a
  // map hidden for a moment (zero size) stays.
  const [ready, setReady] = useState(false);
  if (!ready && sized && fit.bounds) setReady(true);
  useEffect(() => {
    if (!ready || !canvas.current) return;
    const created = create(canvas.current);
    if (!created) return;
    created.touchZoomRotate.disableRotation();
    created.keyboard.disableRotation();
    const look = () => {
      const box = frame.current && controlsBox(frame.current, controls.current);
      const at = ({ x, y }: { x: number; y: number }) => {
        const { lat, lng } = created.unproject([x, y]);
        return { lat, lng };
      };
      setView({ step: created.getZoom(), taken: box ? [[at(box[0]), at(box[1])]] : [] });
    };
    let last: number | null = null;
    const zoomed = () => {
      const next = zoomStep(WORLD_PX * 2 ** created.getZoom());
      if (next === last) return;
      last = next;
      setStep(next);
      look();
    };
    zoomed();
    created.on("zoom", zoomed);
    created.on("moveend", look);
    created.on("resize", look);
    created.on("move", () => place(created));
    created.on("moveend", () => follow(created));
    created.on("resize", () => place(created));
    created.on("click", (event) => {
      const on = event.originalEvent.target;
      // The markers lie over the map and have their own clicks.
      if (on instanceof Element && on.closest("button")) return;
      click({ lat: event.lngLat.lat, lng: event.lngLat.lng });
    });
    setMap(created);
    return () => {
      setMap(null);
      created.remove();
    };
  }, [ready]);

  const drawn = useRef(style);
  useEffect(() => {
    if (!map || drawn.current === style) return;
    drawn.current = style;
    map.setStyle(JSON.parse(style) as StyleSpecification);
  }, [map, style]);

  const move = useEffectEvent(() => {
    if (map && fit.bounds && canvas.current?.clientWidth)
      map.jumpTo(cameraOn(fit.bounds, canvas.current, props.fitPadding));
  });
  useEffect(() => move(), [map, fit.count]);
  useEffect(() => {
    if (map) follow(map);
  }, [map]);
  const zoomTo = (bounds: Bounds) => {
    if (map && canvas.current) map.easeTo(cameraOn(bounds, canvas.current, props.fitPadding));
  };
  useLayoutEffect(() => {
    if (map) place(map);
  }, [map, markers]);

  return (
    <section
      ref={frame}
      // A map that only shows is one picture, named by its label.
      role={interactive ? undefined : "img"}
      aria-label={props.label}
      className={props.className ? `${styles.map} ${props.className}` : styles.map}
      data-renderer="open"
      data-pick={onMapClick ? "" : undefined}
      // Names have a halo in the colour of the land, and what is behind you a grey that shows on it.
      style={{ "--land": ground.land, "--past": ground.past } as CSSProperties}
      {...fit.frameProps}
    >
      <div ref={canvas} className={styles.open} />
      {map &&
        createPortal(
          <div className={styles.markers} inert={!interactive}>
            {markers.map((marker) => (
              <div
                key={marker.id}
                className={styles.spot}
                ref={(element) => {
                  if (!element) return;
                  spots.current.set(marker.id, element);
                  return () => void spots.current.delete(marker.id);
                }}
              >
                <MarkerView
                  marker={marker}
                  selected={marker.id === selectedId}
                  hovered={marker.id === hoveredId}
                  label={labels?.get(marker.id)}
                  stacked={stacked?.get(marker.id)}
                  onClick={(event) => {
                    const members = grouped?.members.get(marker.id);
                    if (members) zoomTo(members);
                    else clickMarker?.(marker.id, event);
                  }}
                  onHover={onMarkerHover && ((on) => onMarkerHover(on ? marker.id : null))}
                />
              </div>
            ))}
          </div>,
          map.getCanvasContainer(),
        )}
      <p className={styles.credit}>
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">
          © OpenMapTiles
        </a>{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap
        </a>
        {layers.style === "outdoors" && (
          <>
            {" "}
            <a href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer">
              © Mapterhorn
            </a>
          </>
        )}
      </p>
      {interactive && (
        <div ref={controls} className={styles.controls}>
          <MapLayers transport={props.city ? undefined : "Railways and stations"} state={transit.state} />
          <IconButton icon="add" label="Zoom in" onClick={() => map?.zoomIn()} />
          <IconButton icon="remove" label="Zoom out" onClick={() => map?.zoomOut()} />
          <IconButton icon="fit_screen" label="Fit to the map" onClick={fit.fitAgain} />
        </div>
      )}
    </section>
  );
}
