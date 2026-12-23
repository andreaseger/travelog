/** Moves `id` so it ends up at `toIndex` in the result; other ids keep their order. */
export function moveId(ids: readonly string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((x) => x !== id);
  if (rest.length === ids.length) return [...ids];
  const index = Math.max(0, Math.min(rest.length, toIndex));
  return [...rest.slice(0, index), id, ...rest.slice(index)];
}

/**
 * Where the drop line goes while the item at `from` is dragged to end up at `to`: the line
 * sits before the item at the returned index (or after the last one when it equals the
 * length). `null` when the item would land where it already is.
 */
export function dropLineIndex(from: number, to: number): number | null {
  if (from === to) return null;
  return to > from ? to + 1 : to;
}
