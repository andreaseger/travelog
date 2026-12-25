/** The day a viewport point is over, when it is a day in the scope row or the phone's row of days. */
export function dropDateAt(point: { x: number; y: number }): string | null {
  for (const element of document.elementsFromPoint(point.x, point.y)) {
    const target = element.closest<HTMLElement>("[data-drop-date],[data-date]");
    if (target) return target.dataset.dropDate ?? target.dataset.date ?? null;
  }
  return null;
}
