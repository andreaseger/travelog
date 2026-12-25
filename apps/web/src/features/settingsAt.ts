import { destinationAt } from "@travelog/domain/rules";
import type { Overview } from "../data/trip.ts";
import type { Placed } from "./nearness.ts";
import { destinationOf, stopOn } from "./TripFrame.tsx";

/**
 * What holds the settings that apply to a place on a day: the Destination it belongs to, else that of
 * the Stop the day ends at, else the Trip.
 */
export function settingsAt(overview: Overview, date: string, place: Placed) {
  const stop = stopOn(overview, date);
  const at =
    destinationAt(place, overview.destinations) ?? (stop && destinationOf(overview, stop.destinationId));
  return at ?? overview.trip;
}
