import { mapColour, stopColour, type MapLook } from "../design/tokens.ts";
import type { MapLine } from "./types.ts";

export type LineStyle = {
  colour: string;
  width: number;
  /** Dash and gap lengths in px; a 0 dash with a round cap draws dots. */
  dash?: [number, number];
};

/** Whether a line is what is selected: itself, or the Leg it is a ride of. */
export const isLineSelected = (line: MapLine, selectedId: string | null | undefined) =>
  ((line.kind === "leg" && line.legId) || line.id) === selectedId;

/**
 * How a Hop or Leg is drawn, shared by every renderer: in ink, grey behind you. Hops walk as dots and
 * ride solid, in the Stop's colour if Stops are coloured, the next one blue. Legs are thin, solid,
 * dashed or dotted by status; the selected one is thick.
 */
export function lineStyle(line: MapLine, look: MapLook, selected = false): LineStyle {
  const c = mapColour(look);
  if (line.kind === "ring") return { colour: c.rule, width: 1, dash: [5, 4] };
  if (line.kind === "hop") {
    const own = line.when === "past" ? c.past : line.when === "now" ? c.now : stopColour(line.stop, look);
    return line.mode === "walk"
      ? { colour: own, width: 4, dash: [0, 8] }
      : { colour: own, width: line.when === "now" ? 4 : 3 };
  }
  const own = selected || line.when !== "past" ? c.ink : c.past;
  const width = selected ? 4 : 1.5;
  if (line.status === "planned") return { colour: own, width, dash: selected ? [10, 7] : [5, 4] };
  if (line.status === "idea")
    return { colour: own, width: selected ? 4 : 2, dash: selected ? [0, 8] : [0, 5] };
  return { colour: own, width };
}
