import type { Overview } from "../../data/trip.ts";
import { stopOn, todayIso } from "../TripFrame.tsx";
import { openScope, stopAt } from "./logic.ts";

// Where the Trip's Stops, Destinations and days live, as options for navigate(), redirect() and Link.

/** A Stop's view: on `day`, on all of it (`null`), or where it opens by itself (left out). */
export function stopLink(tripId: string, overview: Overview, stopId: string, day?: string | null) {
  const stop = overview.stops.find((s) => s.id === stopId);
  const search = day ? { day } : day === undefined && stop ? openScope(stop, todayIso(overview)) : {};
  return { to: "/trips/$tripId/stops/$stopId", params: { tripId, stopId }, search } as const;
}

/** A Destination's Stop, or its own page when it has none (a Day Trip, a Stopover). */
export function destinationLink(tripId: string, overview: Overview, destinationId: string) {
  const stop = stopAt(overview.stops, destinationId, todayIso(overview));
  return stop
    ? stopLink(tripId, overview, stop.id)
    : ({ to: "/trips/$tripId/destinations/$destinationId", params: { tripId, destinationId } } as const);
}

/** A day in its Stop (the arriving one on a Travel Day), or on its own when no Stop has it. */
export function dayLink(tripId: string, overview: Overview, date: string) {
  const stop = stopOn(overview, date);
  return stop
    ? stopLink(tripId, overview, stop.id, date)
    : ({ to: "/trips/$tripId/days/$date", params: { tripId, date } } as const);
}
