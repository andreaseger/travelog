import { Link, type LinkProps } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { breakpoints } from "../design/tokens.ts";
import { useMediaQuery } from "../lib/useMediaQuery.ts";
import { MapPlace } from "./mapPlace.ts";
import styles from "./DesktopShell.module.css";

export type DesktopShellProps = {
  /** The Trip's name; it leads to All Trips. */
  title?: string;
  /** Outside a Trip, what stands in place of its name and the way to its Route. */
  head?: ReactNode;
  /** The way to the Route, underlined on the Route itself. The night bar leads everywhere else. */
  route?: { link: LinkProps; current: boolean };
  /** The night bar, or inside a Stop its days; takes the free width of the top bar. */
  bar?: ReactNode;
  /** The sync mark. */
  status?: ReactNode;
  /** The menu, at the right end. */
  menu?: ReactNode;
  /** Banners that stay while something is true: offline, syncing, Conflicts. */
  banner?: ReactNode;
  /** The list pane: always there, because every map has a list next to it. */
  list: ReactNode;
  listLabel?: string;
  /** The map pane; optional, and the list grows without it. */
  map?: ReactNode;
  /** The detail pane. Leave it out when nothing is selected: it closes and the map takes the space. */
  detail?: ReactNode;
  detailLabel?: string;
  /** The details take all the room beside the list, on a page without a map. */
  wideDetail?: boolean;
  /** Fill the parent instead of the viewport, e.g. inside a frame on the kit page. */
  embedded?: boolean;
};

/**
 * Tablet, desktop and wide layout. Panes follow the shell's own width (container queries):
 * tablet (600–1023) list 360 | map, with details sliding over the map from the right;
 * desktop (1024–1439) list 360 | map ≥ 400 | detail 360; wide (≥ 1440) 400 | flexible | 400.
 * On a foldable reporting two screen segments, the list | map split follows the fold.
 */
export function DesktopShell({
  title,
  head,
  route,
  bar,
  status,
  menu,
  banner,
  list,
  listLabel = "List",
  map,
  detail,
  detailLabel = "Details",
  wideDetail,
  embedded,
}: DesktopShellProps) {
  const [mapPane, setMapPane] = useState<HTMLElement | null>(null);
  // Below it the details lie over the map.
  const beside = useMediaQuery(`(min-width: ${breakpoints.desktop}px)`);
  return (
    <div className={`${styles.shell} ${embedded ? styles.embedded : ""}`}>
      <header className={styles.topBar}>
        {head}
        {title && (
          <Link to="/" className={styles.title} data-tip="All Trips" aria-label={`${title}, All Trips`}>
            {title}
          </Link>
        )}
        {route && (
          <Link {...route.link} className={styles.route} aria-current={route.current ? "page" : undefined}>
            Route
          </Link>
        )}
        <div className={styles.bar}>{bar}</div>
        <div className={styles.end}>
          {status}
          {menu}
        </div>
      </header>
      {banner}
      <div
        className={styles.panes}
        data-map={map ? "" : undefined}
        data-detail={detail ? "" : undefined}
        data-wide-detail={wideDetail || undefined}
      >
        <MapPlace value={beside ? mapPane : null}>
          <section aria-label={listLabel} className={styles.list}>
            {list}
          </section>
          {map && (
            <div ref={setMapPane} className={styles.map}>
              {map}
            </div>
          )}
          {detail && (
            <section aria-label={detailLabel} className={styles.detail}>
              {detail}
            </section>
          )}
        </MapPlace>
      </div>
    </div>
  );
}
