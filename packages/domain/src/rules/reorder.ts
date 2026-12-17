import { addDays, daysBetween } from "./dates.ts";
import { type RouteStay, type RouteStop, sortStops } from "./route.ts";

export type ReorderResult =
  | {
      ok: true;
      stops: { id: string; position: number; arriveDate: string; departDate: string }[];
      stays: { id: string; checkInDate: string; checkOutDate: string }[];
    }
  | { ok: false; error: string };

/**
 * Puts the Stops in a new order. Each Stop keeps its number of nights, and the route is laid out
 * again back to back from the first arrival date. Stays that are not booked move with their Stop;
 * booked ones stay put and show up as Conflicts.
 */
export function reorderStops(input: {
  stops: readonly RouteStop[];
  stays: readonly RouteStay[];
  orderedIds: readonly string[];
}): ReorderResult {
  const current = sortStops(input.stops);
  const byId = new Map(current.map((s) => [s.id, s]));
  if (
    input.orderedIds.length !== current.length ||
    new Set(input.orderedIds).size !== current.length ||
    !input.orderedIds.every((id) => byId.has(id))
  ) {
    return { ok: false, error: "The order must list every Stop of the Trip exactly once" };
  }
  const first = current[0];
  if (!first) return { ok: true, stops: [], stays: [] };

  let arriveDate = first.arriveDate;
  const stops = input.orderedIds.map((id, position) => {
    const stop = byId.get(id)!;
    const departDate = addDays(arriveDate, daysBetween(stop.arriveDate, stop.departDate));
    const placed = { id, position, arriveDate, departDate };
    arriveDate = departDate;
    return placed;
  });

  const stays = input.stays.flatMap((stay) => {
    const before = byId.get(stay.stopId);
    const after = stops.find((s) => s.id === stay.stopId);
    if (!before || !after || stay.bookingStatus === "booked") return [];
    const delta = daysBetween(before.arriveDate, after.arriveDate);
    if (delta === 0) return [];
    return [
      {
        id: stay.id,
        checkInDate: addDays(stay.checkInDate, delta),
        checkOutDate: addDays(stay.checkOutDate, delta),
      },
    ];
  });

  return {
    ok: true,
    stops: stops.filter((s) => {
      const before = byId.get(s.id)!;
      return (
        before.position !== s.position ||
        before.arriveDate !== s.arriveDate ||
        before.departDate !== s.departDate
      );
    }),
    stays,
  };
}
