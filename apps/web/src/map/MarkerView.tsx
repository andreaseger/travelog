import type { CSSProperties, MouseEvent } from "react";
import { Icon } from "../components/Icon.tsx";
import { stopTone } from "../design/tokens.ts";
import type { Label } from "./labels.ts";
import type { Stacked } from "./stackStops.ts";
import type { MapMarker } from "./types.ts";
import styles from "./MarkerView.module.css";

const kindName: Record<MapMarker["kind"], string> = {
  stop: "Stop",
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
  if (marker.kind === "idea" && marker.when === "past") parts.push("visited before");
  if (marker.unbooked) parts.push("not booked yet");
  if (selected) parts.push("selected");
  return parts.join(", ");
}

const isTile = (kind: MapMarker["kind"]) => kind === "visit" || kind === "idea" || kind === "nextUp";

/**
 * One marker, drawn the same way by every renderer: a button centred on its point (the parent
 * positions it with `style`), with its name beside it when `label` gives it a side.
 */
export function MarkerView({
  marker,
  selected,
  hovered,
  label,
  stacked,
  style,
  onClick,
  onHover,
}: {
  marker: MapMarker;
  selected: boolean;
  hovered?: boolean;
  label?: Label;
  /** A Stop's place among tiles that are close to it. */
  stacked?: Stacked;
  style?: CSSProperties;
  onClick?: (event: MouseEvent) => void;
  onHover?: (hovering: boolean) => void;
}) {
  const { kind, when } = marker;
  const side = label?.side ?? (selected || hovered ? "right" : undefined);
  return (
    <button
      type="button"
      className={[
        styles.marker,
        styles[kind],
        when && styles[when],
        marker.faded && styles.faded,
        (marker.open || marker.unbooked) && styles.open,
        selected && styles.selected,
        hovered && !selected && styles.hovered,
      ]
        .filter(Boolean)
        .join(" ")}
      data-crowded={stacked?.crowded || undefined}
      style={
        stacked ? { ...style, margin: `${stacked.y}px 0 0 ${stacked.x}px`, zIndex: stacked.z + 1 } : style
      }
      data-stop={kind === "stop" && marker.stop ? stopTone(marker.stop) : undefined}
      aria-label={markerName(marker, selected)}
      aria-pressed={kind === "you" ? undefined : selected}
      onClick={onClick}
      onPointerEnter={() => onHover?.(true)}
      onPointerLeave={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
    >
      <Face marker={marker} large={selected} />
      {side && kind !== "you" && (
        <span
          className={styles.name}
          data-side={side}
          data-cut={label?.width ? "" : undefined}
          style={label?.width ? { maxWidth: Math.ceil(label.width) } : undefined}
        >
          {marker.label}
          {marker.local && <span lang={marker.local.lang}> {marker.local.text}</span>}
          {marker.time && !label?.width && <time> {marker.time}</time>}
        </span>
      )}
    </button>
  );
}

/** What stands on the tile: a number, a tick, a bed or the category. */
function Face({ marker, large }: { marker: MapMarker; large: boolean }) {
  const { kind, number, icon } = marker;
  if (kind === "done") return <Icon name="check" size={18} />;
  if (kind === "stay") return <Icon name="bed" filled size={21} />;
  if (kind === "stop" || kind === "cluster" || (isTile(kind) && number !== undefined))
    return <span>{number}</span>;
  if ((isTile(kind) || kind === "preview") && icon) return <Icon name={icon} filled size={large ? 22 : 18} />;
  return null;
}
