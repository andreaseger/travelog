import { IconButton } from "../../components/index.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import type { SegmentItem, VisitItem } from "../day/plan.ts";
import styles from "./Days.module.css";

/** What is next up in one line, while the map has the screen. */
export function NextUpLine({ item, onOpen }: { item: VisitItem | SegmentItem; onOpen: () => void }) {
  const maps = useMapLinks();
  const segment = item.kind === "segment" ? item.segment : null;
  const to = segment
    ? maps.directions({ name: segment.fromName, lat: segment.fromLat, lng: segment.fromLng }, "transit")
    : item.kind !== "segment" && item.entry.idea && maps.directions(item.entry.idea, item.hop?.mode);
  return (
    <div className={styles.nextLine}>
      <button type="button" onClick={onOpen}>
        <span className={styles.nextLineTime}>Next up {segment?.departTime ?? item.arrive}</span>
        <span className={styles.nextLineName}>
          {segment
            ? `${segment.fromName} → ${segment.toName}`
            : item.kind !== "segment" && item.entry.idea?.name}
        </span>
      </button>
      {to && (
        <IconButton
          icon="navigation"
          label={segment ? "To the station" : "Navigate"}
          size={24}
          tooltip={false}
          onClick={() => maps.open(to.href)}
        />
      )}
    </div>
  );
}
