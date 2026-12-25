import { isInCity } from "@travelog/domain/rules";
import type { Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationOfStop } from "../nearness.ts";
import { isPhoneNow } from "../../lib/useMediaQuery.ts";
import { stopOn, todayIso } from "../TripFrame.tsx";
import { openScope, stopAt } from "./logic.ts";

// Where the Trip's Stops, Ideas and days live, as options for navigate(), redirect() and Link.

/** The phone's Days, on today when no date is given. */
export const daysLink = (tripId: string, date?: string) =>
  ({ to: "/trips/$tripId/days", params: { tripId }, search: date ? { date } : {} }) as const;

/**
 * A Stop's view: on `day`, on all of it (`null`), or where it opens by itself (left out). On the phone
 * that is always all of it: its days are in Days, where the route sends one that is asked for.
 */
export function stopLink(tripId: string, overview: Overview, stopId: string, day?: string | null) {
  const stop = overview.stops.find((s) => s.id === stopId);
  const search = day
    ? { day }
    : day === undefined && stop && !isPhoneNow()
      ? openScope(stop, todayIso(overview))
      : {};
  return { to: "/trips/$tripId/stops/$stopId", params: { tripId, stopId }, search } as const;
}

/** The Ideas view on the Route level, on one Idea if given. */
export const ideasLink = (tripId: string, idea?: string) =>
  ({ to: "/trips/$tripId/route", params: { tripId }, search: { tab: "ideas", idea } }) as const;

/** A Destination's Stop, or the Ideas view when it has none. */
export function destinationLink(tripId: string, overview: Overview, destinationId: string) {
  const stop = stopAt(overview.stops, destinationId, todayIso(overview));
  return stop ? stopLink(tripId, overview, stop.id) : ideasLink(tripId);
}

/** An Idea: all of the Stop whose city it is in, else the Ideas view, on its details. */
export function ideaLink(
  tripId: string,
  overview: Overview,
  idea: Pick<Idea, "id" | "destinationId" | "lat" | "lng">,
) {
  const own = overview.stops.find((s) => isInCity(idea, destinationOfStop(overview, s)));
  const stop = own && stopAt(overview.stops, own.destinationId, todayIso(overview));
  return stop
    ? ({
        to: "/trips/$tripId/stops/$stopId",
        params: { tripId, stopId: stop.id },
        search: { idea: idea.id },
      } as const)
    : ideasLink(tripId, idea.id);
}

/** A day in its Stop (the arriving one on a Travel Day), or on its own when no Stop has it. */
export function dayLink(tripId: string, overview: Overview, date: string) {
  const stop = stopOn(overview, date);
  return stop
    ? stopLink(tripId, overview, stop.id, date)
    : ({ to: "/trips/$tripId/days/$date", params: { tripId, date } } as const);
}
