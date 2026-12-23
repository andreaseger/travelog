import { colour, lineColourForStop, type ColourMode } from "../design/tokens.ts";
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
 * How a Hop or Leg is drawn, shared by every renderer. Hops take the Stop's colour (walk dots,
 * transit 6 px, car 4 px); Legs are ink (booked solid, planned dashed, idea dotted) and a
 * selected Leg turns sign blue.
 */
export function lineStyle(line: MapLine, mode: ColourMode, selected = false): LineStyle {
  if (line.kind === "hop") {
    const hex = lineColourForStop(line.stop).hex;
    if (line.mode === "walk") return { colour: hex, width: 5, dash: [0, 10] };
    return { colour: hex, width: line.mode === "transit" ? 6 : 4 };
  }
  if (line.kind === "ring") return { colour: colour[mode].signBlue, width: 2, dash: [8, 6] };
  const ink = selected ? colour[mode].signBlue : colour[mode].ink;
  const width = selected ? 4 : 3;
  if (line.status === "planned") return { colour: ink, width, dash: [12, 8] };
  if (line.status === "idea") return { colour: ink, width, dash: [0, 8] };
  return { colour: ink, width };
}
