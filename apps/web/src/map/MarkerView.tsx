import type { CSSProperties, MouseEvent } from "react";
import { Icon } from "../components/Icon.tsx";
import { lineColourForStop } from "../design/tokens.ts";
import type { MapMarker } from "./types.ts";
import styles from "./MarkerView.module.css";

const kindName: Record<MapMarker["kind"], string> = {
  stay: "Stay",
  stopover: "Stopover",
  visit: "Visit",
  nextUp: "Next up",
  done: "Done",
  idea: "Idea",
  ideaDot: "Idea",
  cluster: "Group",
  you: "You are here",
  preview: "not saved yet",
};

/** The accessible name a renderer gives a marker: "Kappabashi, Visit 2, selected". */
export function markerName(marker: MapMarker, selected: boolean) {
  const parts = [marker.label];
  if (marker.kind === "cluster") parts.push(`${marker.number ?? 0} Ideas`);
  else if (marker.kind !== "you")
    parts.push(marker.number ? `${kindName[marker.kind]} ${marker.number}` : kindName[marker.kind]);
  if (selected) parts.push("selected");
  return parts.join(", ");
}

/**
 * One marker, drawn the same way by every renderer: a button centred on its point (the parent
 * positions it with `style`), with the order number and, when selected, the label beside it.
 */
export function MarkerView({
  marker,
  selected,
  hovered,
  style,
  onClick,
  onHover,
}: {
  marker: MapMarker;
  selected: boolean;
  hovered?: boolean;
  style?: CSSProperties;
  onClick?: (event: MouseEvent) => void;
  onHover?: (hovering: boolean) => void;
}) {
  const { kind } = marker;
  const colour = marker.stop && kind === "visit" ? lineColourForStop(marker.stop).hex : undefined;
  const labelled = selected || kind === "preview" || kind === "stopover";
  const showNumber =
    marker.number !== undefined && (kind === "visit" || kind === "done" || kind === "nextUp");
  const icon = kind === "done" ? "check" : marker.icon;
  return (
    <button
      type="button"
      className={[
        styles.marker,
        styles[kind],
        marker.faded && !selected && !hovered && styles.faded,
        selected && styles.selected,
        hovered && styles.hovered,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ ...style, background: colour }}
      aria-label={markerName(marker, selected)}
      aria-pressed={kind === "you" ? undefined : selected}
      onClick={onClick}
      onPointerEnter={() => onHover?.(true)}
      onPointerLeave={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
    >
      {kind === "cluster" ? (
        <span className={styles.count}>{marker.number}</span>
      ) : (
        icon &&
        kind !== "stay" &&
        kind !== "stopover" &&
        kind !== "ideaDot" &&
        kind !== "you" &&
        kind !== "preview" && <Icon name={icon} filled={kind !== "done"} size={kind === "idea" ? 16 : 20} />
      )}
      {(showNumber || labelled) && (
        <span className={styles.side}>
          {showNumber && <span className={styles.number}>{marker.number}</span>}
          {labelled && <span className={styles.label}>{marker.label}</span>}
        </span>
      )}
    </button>
  );
}
