import type { ReactNode } from "react";
import { Segmented } from "../components/Segmented.tsx";
import styles from "./DesktopShell.module.css";

/** The three zoom levels: the Route, a Destination's idea board, and the Day Plans. */
export type ZoomLevel = "route" | "board" | "days";
const zoomLevels = [
  { value: "route", label: "Route" },
  { value: "board", label: "Board" },
  { value: "days", label: "Days" },
] as const;

export type Crumb = { label: string; href?: string; lang?: string };

export type DesktopShellProps = {
  /** Trip › Destination › Day; the last one is the current page. */
  breadcrumb: readonly Crumb[];
  view: ZoomLevel;
  onViewChange: (view: ZoomLevel) => void;
  /** The route strip, centred in the top bar (hidden below desktop width). */
  routeStrip?: ReactNode;
  /** The sync pill. */
  status?: ReactNode;
  /** Search, share and other icon buttons at the right end of the top bar. */
  actions?: ReactNode;
  /** A sticky bar under the top bar, such as the day strip. */
  subBar?: ReactNode;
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
  breadcrumb,
  view,
  onViewChange,
  routeStrip,
  status,
  actions,
  subBar,
  banner,
  list,
  listLabel = "List",
  map,
  detail,
  detailLabel = "Details",
  embedded,
}: DesktopShellProps) {
  return (
    <div className={`${styles.shell} ${embedded ? styles.embedded : ""}`}>
      <header className={styles.topBar}>
        <a href="/" className={styles.mark}>
          <img src="/favicon.svg" width={30} height={30} alt="Travelog" />
        </a>
        <nav aria-label="Breadcrumb" className={styles.crumbs}>
          <ol>
            {breadcrumb.map((crumb, index) => {
              const last = index === breadcrumb.length - 1;
              return (
                <li key={`${index}-${crumb.label}`} lang={crumb.lang}>
                  {crumb.href && !last ? (
                    <a href={crumb.href}>{crumb.label}</a>
                  ) : (
                    <span aria-current={last ? "page" : undefined}>{crumb.label}</span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <Segmented label="Zoom level" options={zoomLevels} value={view} onChange={onViewChange} />
        <div className={styles.strip}>{routeStrip}</div>
        {status}
        {actions && <div className={styles.actions}>{actions}</div>}
      </header>
      {banner}
      {subBar && <div className={styles.subBar}>{subBar}</div>}
      <div className={styles.panes} data-map={map ? "" : undefined} data-detail={detail ? "" : undefined}>
        <section aria-label={listLabel} className={styles.list}>
          {list}
        </section>
        {map && <div className={styles.map}>{map}</div>}
        {detail && (
          <section aria-label={detailLabel} className={styles.detail}>
            {detail}
          </section>
        )}
      </div>
    </div>
  );
}
