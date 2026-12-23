import type { Point } from "./projection.ts";

/** Room between a name and the buttons, in px. */
const ROOM = 4;

/**
 * The corner of the map its buttons take, as two opposite points in px: from their left edge to the
 * map's, and all of it above them, where a screen may put its own.
 */
export function controlsBox(frame: HTMLElement, controls: HTMLElement | null): [Point, Point] | null {
  if (!controls) return null;
  return [
    { x: controls.offsetLeft - ROOM, y: 0 },
    { x: frame.clientWidth, y: controls.offsetTop + controls.offsetHeight + ROOM },
  ];
}
