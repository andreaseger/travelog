import type { LegOption, RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { transportIcons } from "../../design/tokens.ts";
import type { LegPlace } from "./forms.tsx";

export const modeIcon = (mode: string) => transportIcons[mode as keyof typeof transportIcons] ?? "commute";

/** Where a Leg starts or ends: its Stop's Destination, or Home. */
export function legPlace(overview: Overview, stopId: string | null, end: "from" | "to"): LegPlace {
  const stop = overview.stops.find((s) => s.id === stopId);
  const destination = overview.destinations.find((d) => d.id === stop?.destinationId);
  if (!stop || !destination)
    return {
      name: overview.trip.homeName,
      timeZone: overview.trip.homeTimeZone,
      date: end === "from" ? overview.trip.startDate : overview.trip.endDate,
    };
  return { name: destination.name, timeZone: destination.timeZone, date: stop.departDate };
}

/** Puts a deleted Leg Option back, Segments and all (the Undo of its toast). */
export function restoreOption(mutations: RouteMutations, legId: string, option: LegOption) {
  mutations.createOption.mutate({
    legId,
    id: option.id,
    ...(option.titleCustom && { title: option.title }),
    mode: option.mode,
    bookingStatus: option.bookingStatus,
    price: option.price,
    currency: option.currency,
    notes: option.notes,
    select: option.selected,
    ...((option.fromStopoverId || option.toStopoverId) && {
      ride: { from: option.fromStopoverId, to: option.toStopoverId },
    }),
    segments: option.segments.map(
      ({ legOptionId: _l, position: _p, createdAt: _c, updatedAt: _u, ...s }) => s,
    ),
  });
}

export const LEG_NOTES_HINT = "Links, timetables, where to buy the ticket…";
