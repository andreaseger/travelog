import { dateRange, daysBetween } from "./dates.ts";
import {
  onRoute,
  type RouteLeg,
  type RouteSegment,
  type RouteStop,
  selectedSegmentsByLeg,
  sortStops,
} from "./route.ts";

export type Day = {
  date: string;
  /** Day 1 is the Trip's start date. */
  dayNumber: number;
  /** The Stop(s) the date belongs to, in route order. A departure date belongs to both Stops. */
  stopIds: string[];
  /** Legs on the route whose selected Leg Option has a Segment under way on this date: departing, arriving, or overnight in between. */
  travelLegIds: string[];
  isTravelDay: boolean;
  /** A date outside every Stop: leaving Home before the first Stop, or coming back after the last. */
  isHome: boolean;
};

/** Derives every Day of a Trip from its dates; Days are never stored, so they cannot drift. */
export function deriveDays(input: {
  startDate: string;
  endDate: string;
  stops: readonly RouteStop[];
  legs: readonly RouteLeg[];
  segments: readonly RouteSegment[];
}): Day[] {
  const stops = sortStops(input.stops);
  const legs = input.legs.filter(onRoute(stops));
  const segmentsByLeg = selectedSegmentsByLeg(legs, input.segments);
  return dateRange(input.startDate, input.endDate).map((date, i) => {
    const stopIds = stops.filter((s) => s.arriveDate <= date && date <= s.departDate).map((s) => s.id);
    const travelLegIds = legs
      .filter((leg) => segmentsByLeg.get(leg.id)?.some((s) => s.departDate <= date && date <= s.arriveDate))
      .map((leg) => leg.id);
    return {
      date,
      dayNumber: i + 1,
      stopIds,
      travelLegIds,
      isTravelDay: travelLegIds.length > 0,
      isHome: stopIds.length === 0,
    };
  });
}

/** Day number of a date (1-based), or null when it is outside the Trip. */
export function dayNumberOf(trip: { startDate: string; endDate: string }, date: string): number | null {
  if (date < trip.startDate || date > trip.endDate) return null;
  return daysBetween(trip.startDate, date) + 1;
}
