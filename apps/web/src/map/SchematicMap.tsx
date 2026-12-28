import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { IconButton } from "../components/Button.tsx";
import { useLook } from "../lib/useMediaQuery.ts";
import { isLineSelected, lineStyle } from "./lineStyle.ts";
import { controlsBox } from "./controlsBox.ts";
import { groupMarkers, zoomStep } from "./groupMarkers.ts";
import { labelSides } from "./labels.ts";
import { stackStops } from "./stackStops.ts";
import { MarkerView } from "./MarkerView.tsx";
import { arcPath, fitPadding, fitProjection, type Bounds, type Point } from "./projection.ts";
import type { MapViewProps } from "./types.ts";
import { useMapFit } from "./useMapFit.ts";
import { useMarkerClicks } from "./useMarkerClicks.ts";
import styles from "./Map.module.css";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 16;

/** Grid steps in degrees, from a few blocks to a whole country. */
const GRID_STEPS = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];

/**
 * The map without a map source: markers and lines projected onto grey, with a faint grid for streets.
 * The app stays fully usable (and testable) without one.
 */
export function SchematicMap({
  label,
  markers,
  lines = [],
  selectedId,
  hoveredId,
  onMarkerClick,
  onMarkerHover,
  onMapClick,
  fitTo,
  fitKey,
  fallback,
  groupIdeas,
  onView,
  fitPadding: extraPadding,
  className,
  interactive = true,
}: MapViewProps) {
  const look = useLook();
  const clickMarker = useMarkerClicks(onMarkerClick);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const controls = useRef<HTMLDivElement>(null);
  const [buttons, setButtons] = useState<[Point, Point] | null>(null);
  const [view, setView] = useState({ zoom: 1, pan: { x: 0, y: 0 } });
  const drag = useRef<{ x: number; y: number; pan: Point; moved: boolean } | null>(null);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      setButtons(controlsBox(element, controls.current));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The projection fits `bounds`; zoom and pan are the user's own on top and start over on a fit.
  const fit = useMapFit({ markers, lines, fitTo, fitKey, fallback });
  const [viewCount, setViewCount] = useState(fit.count);
  if (viewCount !== fit.count) {
    setViewCount(fit.count);
    setView({ zoom: 1, pan: { x: 0, y: 0 } });
  }
  const bounds = fit.bounds;
  const projection =
    bounds && size.width > 0
      ? fitProjection(bounds, size.width, size.height, fitPadding(extraPadding))
      : null;
  const centre = { x: size.width / 2, y: size.height / 2 };
  const toScreen = (p: Point): Point => ({
    x: (p.x - centre.x) * view.zoom + centre.x + view.pan.x,
    y: (p.y - centre.y) * view.zoom + centre.y + view.pan.y,
  });
  /** Undoes the zoom and pan, then the fit. */
  const fromScreen = (p: Point) =>
    projection!.unproject({
      x: (p.x - centre.x - view.pan.x) / view.zoom + centre.x,
      y: (p.y - centre.y - view.pan.y) / view.zoom + centre.y,
    });
  const at = (position: { lat: number; lng: number }) => toScreen(projection!.project(position));

  const zoomAround = (factor: number, q: Point = centre) =>
    setView(({ zoom, pan }) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
      const base = {
        x: (q.x - centre.x - pan.x) / zoom + centre.x,
        y: (q.y - centre.y - pan.y) / zoom + centre.y,
      };
      return {
        zoom: next,
        pan: {
          x: q.x - centre.x - (base.x - centre.x) * next,
          y: q.y - centre.y - (base.y - centre.y) * next,
        },
      };
    });

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, pan: view.pan, moved: false };
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) start.moved = true;
    setView((v) => ({
      ...v,
      pan: { x: start.pan.x + event.clientX - start.x, y: start.pan.y + event.clientY - start.y },
    }));
  };
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    drag.current = null;
    if (!start || start.moved || !onMapClick || !projection) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const p = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    onMapClick(fromScreen(p));
  };
  const onWheel = (event: WheelEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    zoomAround(event.deltaY < 0 ? 1.2 : 1 / 1.2, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  };

  const grouped =
    groupIdeas && projection
      ? groupMarkers(markers, zoomStep(projection.scale * view.zoom), [selectedId, hoveredId])
      : null;
  const shown = grouped?.markers ?? markers;
  const step = projection ? Math.log2((projection.scale * view.zoom) / 512) : null;
  const labels =
    step === null
      ? null
      : labelSides(
          shown,
          step,
          [selectedId, hoveredId],
          lines,
          buttons ? [[fromScreen(buttons[0]), fromScreen(buttons[1])]] : [],
        );
  const stacked = step === null ? null : stackStops(shown, step, [selectedId, hoveredId]);
  const zoomTo = ({ north, south, east, west }: Bounds) => {
    const p = projection!.project({ lat: (north + south) / 2, lng: (east + west) / 2 });
    const zoom = Math.min(MAX_ZOOM, view.zoom * 4);
    setView({ zoom, pan: { x: (centre.x - p.x) * zoom, y: (centre.y - p.y) * zoom } });
  };
  const follow = useEffectEvent(() => {
    if (!projection) return;
    const { x, y } = {
      x: centre.x - view.pan.x / view.zoom,
      y: centre.y - view.pan.y / view.zoom,
    };
    onView?.({
      center: projection.unproject({ x, y }),
      span: (size.width / (projection.scale * view.zoom)) * 360,
      height:
        projection.unproject({ x, y: y - size.height / 2 / view.zoom }).lat -
        projection.unproject({ x, y: y + size.height / 2 / view.zoom }).lat,
    });
  });
  useEffect(() => follow(), [view, size, fit.count]);

  const grid = projection && bounds ? gridLines(bounds, projection.project, toScreen, size) : [];

  return (
    <section
      ref={frame}
      // A map that only shows is one picture, named by its label.
      role={interactive ? undefined : "img"}
      aria-label={label}
      className={className ? `${styles.map} ${className}` : styles.map}
      data-renderer="schematic"
      {...fit.frameProps}
    >
      <svg
        className={styles.canvas}
        data-pick={onMapClick ? "" : undefined}
        width={size.width}
        height={size.height}
        aria-hidden="true"
        {...(interactive && {
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: () => (drag.current = null),
          onWheel,
        })}
      >
        <g className={styles.grid}>
          {grid.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        {projection &&
          lines.map((line) => {
            const style = lineStyle(line, look, isLineSelected(line, selectedId));
            const points = line.path.map(at);
            const d =
              line.kind === "leg" && line.flight && points.length >= 2
                ? arcPath(points[0]!, points.at(-1)!)
                : points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");
            return (
              <path
                key={line.id}
                d={d}
                fill="none"
                style={{ stroke: style.colour }}
                strokeWidth={style.width}
                strokeDasharray={style.dash?.join(" ")}
                strokeLinecap={style.dash?.[0] === 0 ? "round" : "butt"}
                strokeLinejoin="round"
              />
            );
          })}
      </svg>
      {projection && (
        <div className={styles.markers} inert={!interactive}>
          {shown.map((marker) => {
            const p = at(marker.position);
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
                  if (members) zoomTo(members);
                  else clickMarker?.(marker.id, event);
                }}
                onHover={onMarkerHover && ((on) => onMarkerHover(on ? marker.id : null))}
              />
            );
          })}
        </div>
      )}
      {interactive && (
        <div ref={controls} className={styles.controls}>
          <IconButton icon="add" label="Zoom in" onClick={() => zoomAround(1.5)} />
          <IconButton icon="remove" label="Zoom out" onClick={() => zoomAround(1 / 1.5)} />
          <IconButton icon="fit_screen" label="Fit to the map" onClick={fit.fitAgain} />
        </div>
      )}
      <span className={styles.attribution}>Schematic map</span>
    </section>
  );
}

/** Faint lines of equal latitude and longitude, spaced so about eight cross the fitted area. */
function gridLines(
  bounds: Bounds,
  project: (p: { lat: number; lng: number }) => Point,
  toScreen: (p: Point) => Point,
  size: { width: number; height: number },
): string[] {
  const span = Math.max(bounds.north - bounds.south, bounds.east - bounds.west, 0.004);
  const step = GRID_STEPS.find((s) => span / s <= 8) ?? 10;
  const pad = span * 3;
  const south = Math.floor((bounds.south - pad) / step) * step;
  const north = Math.min(84, bounds.north + pad);
  const west = Math.floor((bounds.west - pad) / step) * step;
  const east = bounds.east + pad;
  const out: string[] = [];
  const line = (a: Point, b: Point) => `M${a.x} ${a.y}L${b.x} ${b.y}`;
  for (let lat = Math.max(-84, south); lat <= north; lat += step) {
    out.push(line(toScreen(project({ lat, lng: west })), toScreen(project({ lat, lng: east }))));
  }
  for (let lng = west; lng <= east; lng += step) {
    out.push(
      line(toScreen(project({ lat: Math.max(-84, south), lng })), toScreen(project({ lat: north, lng }))),
    );
  }
  return size.width ? out : [];
}
