import {
  distanceMeters,
  isWithinReach,
  kmBetween,
  positionOf,
  type LatLng,
  type NearDestination,
} from "@travelog/domain/rules";
import type { Idea } from "../../data/board.ts";

type Badge = Idea["visits"][number];

/** An Idea that isn't on the day shown, seen from where you are. */
export type Spot = {
  idea: Idea;
  /** The Visit planned on another day, if any: putting it on this day moves that one. */
  visit: Badge | null;
  /** The date it was done on, if that is behind it. */
  done: string | null;
  /** As the crow flies; null for an Idea without a location. */
  meters: number | null;
};

/**
 * The Ideas around the traveller, whatever their city: in or within reach of the day's
 * Destinations, and as far around the traveller, who may be away from all of them.
 */
export function aroundYou(
  ideas: readonly Idea[],
  destinations: readonly NearDestination[],
  you: LatLng | null,
): Idea[] {
  const reach = Math.max(0, ...destinations.map((d) => d.reachKm));
  return ideas.filter(
    (idea) => destinations.some((d) => isWithinReach(idea, d)) || (kmBetween(idea, you) ?? Infinity) <= reach,
  );
}

/**
 * Everything else around, nearest first, what is still open before what is done: Ideas without a Visit on `date`, whether
 * unplanned, skipped before, planned for another day or done on one.
 * Ideas without a location come last.
 */
export function nearby(ideas: readonly Idea[], date: string, from: LatLng | null): Spot[] {
  return ideas
    .filter((idea) => !idea.visits.some((v) => v.date === date))
    .map((idea) => {
      const at = positionOf(idea);
      const planned = idea.visits
        .filter((v) => v.status === "planned")
        .sort((a, b) => a.date.localeCompare(b.date));
      const done = idea.visits
        .flatMap((v) => (v.status === "done" ? [v.date] : []))
        .sort()
        .at(-1);
      return {
        idea,
        done: (!planned.length && done) || null,
        visit: planned.find((v) => v.date > date) ?? planned[0] ?? null,
        meters: from && at ? distanceMeters(from, at) : null,
      };
    })
    .sort(
      (a, b) =>
        Number(!!a.done) - Number(!!b.done) ||
        (a.meters ?? Infinity) - (b.meters ?? Infinity) ||
        a.idea.name.localeCompare(b.idea.name),
    );
}
