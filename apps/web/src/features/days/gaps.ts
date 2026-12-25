import type { DayPlan } from "../../data/day.ts";
import { positionOf } from "@travelog/domain/rules";

// The Android app has the same rule in rules/Day.kt (`gaps`); change both together.

/** Free time worth filling: shorter than this is only waiting. */
const GAP_MIN = 60;
/** A day that ends before this still has its evening free. */
const EVENING = 19 * 60;

/** Time without a plan right after a Visit. */
export type Gap = {
  /** Until the next thing; null when nothing comes after it. */
  minutes: number | null;
  /** When it starts, `HH:MM`. */
  from: string;
};

type Item = Pick<DayPlan["items"][number], "key" | "kind" | "arriveMinutes" | "leaveMinutes" | "leave"> & {
  anchor: string | null;
  hop: { minutes: number } | null;
  entry?: { status: string; idea: { lat: number | null; lng: number | null } | null };
};

/**
 * Where a day has room, by the key of the Visit it comes after: at least an hour before the next
 * thing, or the rest of a day that ends before the evening. Skipped Visits and notes without a
 * fixed time take no time, and without a place there is nothing to look around.
 */
export function gapsOf(items: readonly Item[]): Map<string, Gap> {
  const gaps = new Map<string, Gap>();
  const taken = items.filter(
    (item) =>
      item.key !== "stay:end" &&
      item.entry?.status !== "skipped" &&
      (item.kind !== "note" || item.anchor !== null),
  );
  taken.forEach((item, i) => {
    if (item.kind !== "visit" || !positionOf(item.entry?.idea)) return;
    const next = taken[i + 1];
    const minutes = next ? next.arriveMinutes - item.leaveMinutes - (next.hop?.minutes ?? 0) : null;
    if (minutes === null ? item.leaveMinutes < EVENING : minutes >= GAP_MIN)
      gaps.set(item.key, { minutes, from: item.leave });
  });
  return gaps;
}
