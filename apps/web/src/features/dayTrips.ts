import { addDays } from "@travelog/domain/rules";
import type { Overview } from "../data/trip.ts";

type Destination = Overview["destinations"][number];
/** What both the Trip overview and a Share link's have. */
type Trip = {
  dayTrips: readonly { id?: string; date: string; destinationId: string }[];
  stops: readonly { destinationId: string; arriveDate: string; departDate: string }[];
};

/**
 * The Destinations marked as a Day Trip on a date, in the order they were marked. One whose own
 * Stop has come to cover the date (its dates changed) is no Day Trip that day.
 */
export function dayTripsOn<D extends Pick<Destination, "id" | "name">>(
  overview: Trip & { destinations: readonly D[] },
  date: string,
): { id: string; destination: D }[] {
  return overview.dayTrips.flatMap((trip) => {
    if (trip.date !== date) return [];
    const destination = overview.destinations.find((d) => d.id === trip.destinationId);
    const there = overview.stops.some(
      (s) => s.destinationId === trip.destinationId && s.arriveDate <= date && date <= s.departDate,
    );
    return destination && !there ? [{ id: trip.id ?? destination.id, destination }] : [];
  });
}

/** The Destinations marked as a Day Trip on any date of a span, each once. */
export function dayTripsWithin(overview: Overview, from: string, to: string): Destination[] {
  const found = new Map<string, Destination>();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const { destination } of dayTripsOn(overview, date)) found.set(destination.id, destination);
  }
  return [...found.values()];
}
