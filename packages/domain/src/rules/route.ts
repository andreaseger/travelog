import { addDays } from "./dates.ts";

// The slices of the route the rules work on. Database rows fit these shapes, and so does the web
// app's cached copy, so the same rules run on both sides.

export type RouteTrip = { startDate: string; endDate: string };

export type RouteStop = {
  id: string;
  position: number;
  destinationId: string;
  arriveDate: string;
  departDate: string;
};

export type RouteStay = {
  id: string;
  stopId: string;
  name: string;
  checkInDate: string;
  checkOutDate: string;
  bookingStatus: string;
};

/** A null Stop is Home. */
export type RouteLeg = {
  id: string;
  fromStopId: string | null;
  toStopId: string | null;
  selectedOptionId: string | null;
};

export type RouteLegOption = { id: string; legId: string; bookingStatus: string };

export type RouteSegment = {
  id: string;
  legOptionId: string;
  position: number;
  fromName: string;
  toName: string;
  departDate: string;
  departTime: string;
  departTz: string;
  arriveDate: string;
  arriveTime: string;
  arriveTz: string;
};

export function sortStops<T extends { position: number }>(stops: readonly T[]): T[] {
  return [...stops].sort((a, b) => a.position - b.position);
}

export function nightsOf(stop: { arriveDate: string; departDate: string }): string[] {
  const nights: string[] = [];
  for (let d = stop.arriveDate; d < stop.departDate; d = addDays(d, 1)) nights.push(d);
  return nights;
}

/** Segments of each Leg's selected Leg Option, in order. */
export function selectedSegmentsByLeg<S extends RouteSegment>(
  legs: readonly RouteLeg[],
  segments: readonly S[],
): Map<string, S[]> {
  const out = new Map<string, S[]>();
  for (const leg of legs) {
    if (!leg.selectedOptionId) continue;
    const segs = segments
      .filter((s) => s.legOptionId === leg.selectedOptionId)
      .sort((a, b) => a.position - b.position);
    out.set(leg.id, segs);
  }
  return out;
}
