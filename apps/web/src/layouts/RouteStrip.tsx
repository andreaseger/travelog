import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { lineColourForStop } from "../design/tokens.ts";
import { stripLabels } from "./routeStrip.ts";
import styles from "./RouteStrip.module.css";

export type RouteStripStop = {
  number: number;
  name: string;
  /** Today's Stop: sign yellow, Now. */
  current?: boolean;
  /** The Stop the page shows. */
  active?: boolean;
};

/** Widest a station gets, so a short Trip doesn't stretch across the whole bar. */
const MAX_SLOT = 132;

/**
 * The Trip as a metro line for the top bar: a segment in each Stop's colour and a station for
 * each Stop with its name. Names go under the stations while they fit, then alternate above and
 * below the line, then shorten to codes; hovering or focusing a station shows its full name. The
 * current Stop's dot and name are sign yellow (Now). With `onSelect` the stations are buttons.
 */
export function RouteStrip({
  stops,
  onSelect,
}: {
  stops: readonly RouteStripStop[];
  onSelect?: (stop: number) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { mode, labels } = stripLabels(
    stops.map((s) => s.name),
    width,
  );
  const summary = stops.map((s) => (s.current ? `${s.name} (now)` : s.name)).join(", ");
  return (
    <div
      ref={frame}
      className={styles.strip}
      style={{ maxWidth: stops.length * MAX_SLOT }}
      data-mode={mode}
      role={onSelect ? "group" : "img"}
      aria-label={onSelect ? "Route" : `Route: ${summary}`}
    >
      {stops.map((stop, index) => {
        const label = labels[index];
        const props = {
          className: styles.station,
          "data-current": stop.current || undefined,
          "data-active": stop.active || undefined,
          "data-row": label?.row,
          "data-anchor": label?.anchor,
          style: { "--room": `${label?.room ?? 0}px` } as CSSProperties,
        };
        const inside = (
          <>
            {index < stops.length - 1 && (
              <span className={styles.segment} style={{ background: lineColourForStop(stop.number).hex }} />
            )}
            <span className={styles.dot} />
            <span className={styles.label} aria-hidden="true">
              <span className={styles.short}>{label?.text}</span>
              <span className={styles.full}>{stop.name}</span>
            </span>
          </>
        );
        return onSelect ? (
          <button
            key={stop.number}
            type="button"
            {...props}
            aria-label={`${stop.name}${stop.current ? ", now" : ""}`}
            aria-current={stop.active ? "true" : undefined}
            onClick={() => onSelect(stop.number)}
          >
            {inside}
          </button>
        ) : (
          <span key={stop.number} {...props}>
            {inside}
          </span>
        );
      })}
    </div>
  );
}
