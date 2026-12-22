import { distanceMeters, type LatLng } from "@travelog/domain/rules";
import type { DestinationIdea } from "../../data/day.ts";

type Badge = DestinationIdea["visits"][number];

/** An Idea that isn't on the day shown, seen from where you are. */
export type Spot = {
  idea: DestinationIdea;
  /** The Visit planned on another day, if any: putting it on this day moves that one. */
  visit: Badge | null;
  /** As the crow flies; null for an Idea without a location. */
  meters: number | null;
};

export const locationOf = (place: { lat: number | null; lng: number | null } | null | undefined) =>
  place && place.lat !== null && place.lng !== null ? { lat: place.lat, lng: place.lng } : null;

/**
 * Everything else the Destination has, nearest first: Ideas without a Visit on `date`, whether
 * unplanned, skipped before or planned for another day. What has been done already is left out.
 * Ideas without a location come last.
 */
export function nearby(ideas: readonly DestinationIdea[], date: string, from: LatLng | null): Spot[] {
  return ideas
    .filter((idea) => {
      if (idea.visits.some((v) => v.date === date)) return false;
      return !idea.visits.some((v) => v.status === "done") || idea.visits.some((v) => v.status === "planned");
    })
    .map((idea) => {
      const at = locationOf(idea);
      const planned = idea.visits
        .filter((v) => v.status === "planned")
        .sort((a, b) => a.date.localeCompare(b.date));
      return {
        idea,
        visit: planned.find((v) => v.date > date) ?? planned[0] ?? null,
        meters: from && at ? distanceMeters(from, at) : null,
      };
    })
    .sort(
      (a, b) => (a.meters ?? Infinity) - (b.meters ?? Infinity) || a.idea.name.localeCompare(b.idea.name),
    );
}
