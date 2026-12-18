import { lineColourForStop } from "../design/tokens.ts";
import styles from "./RouteStrip.module.css";

export type RouteStripStop = { number: number; name: string; current?: boolean };

/**
 * The Trip as a metro line for the top bar: a segment in each Stop's colour and a station dot
 * between them. The current Stop's dot is sign yellow (Now). With `onSelect` the dots are buttons.
 */
export function RouteStrip({
  stops,
  onSelect,
}: {
  stops: readonly RouteStripStop[];
  onSelect?: (stop: number) => void;
}) {
  const summary = stops.map((s) => (s.current ? `${s.name} (now)` : s.name)).join(", ");
  return (
    <div className={styles.strip} role={onSelect ? "group" : "img"} aria-label={`Route: ${summary}`}>
      {stops.map((stop, index) => (
        <span key={stop.number} className={styles.stop}>
          {onSelect ? (
            <button
              type="button"
              className={styles.dot}
              data-current={stop.current || undefined}
              aria-label={`${stop.name}${stop.current ? ", now" : ""}`}
              onClick={() => onSelect(stop.number)}
            />
          ) : (
            <span className={styles.dot} data-current={stop.current || undefined} />
          )}
          {index < stops.length - 1 && (
            <span className={styles.segment} style={{ background: lineColourForStop(stop.number).hex }} />
          )}
        </span>
      ))}
    </div>
  );
}
