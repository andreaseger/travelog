import type { RouteLeg, RouteLegOption, RouteSegment, RouteStay, RouteStop } from "../../src/rules/route.ts";

export const stop = (id: string, position: number, arriveDate: string, departDate: string): RouteStop => ({
  id,
  position,
  destinationId: `d-${id}`,
  arriveDate,
  departDate,
});

export const stay = (
  id: string,
  stopId: string,
  checkInDate: string,
  checkOutDate: string,
  bookingStatus = "planned",
): RouteStay => ({ id, stopId, name: `Hotel ${id}`, checkInDate, checkOutDate, bookingStatus });

export const leg = (
  id: string,
  fromStopId: string | null,
  toStopId: string | null,
  selectedOptionId: string | null = `${id}-o`,
): RouteLeg => ({ id, fromStopId, toStopId, selectedOptionId });

export const option = (legId: string, bookingStatus = "planned", id = `${legId}-o`): RouteLegOption => ({
  id,
  legId,
  bookingStatus,
});

export const segment = (
  id: string,
  legOptionId: string,
  depart: [string, string, string?],
  arrive: [string, string, string?],
  position = 0,
): RouteSegment => ({
  id,
  legOptionId,
  position,
  fromName: `${id}-from`,
  toName: `${id}-to`,
  departDate: depart[0],
  departTime: depart[1],
  departTz: depart[2] ?? "Asia/Seoul",
  arriveDate: arrive[0],
  arriveTime: arrive[1],
  arriveTz: arrive[2] ?? "Asia/Seoul",
});
