// Distance-based Hop estimate, used where no Google route is cached. Deliberately rough: the UI
// marks these times with "≈".

import type { HopMode } from "../schema/trip.ts";

export type LatLng = { lat: number; lng: number };
export type HopEstimate = { mode: HopMode; minutes: number; meters: number };

/** Streets and tracks are longer than the straight line; 1.3 is a common urban detour factor. */
const DETOUR = 1.3;
/** Up to this route distance we walk, whatever the travel mode: 20 minutes. */
export const WALK_MAX_METERS = 1500;
/** Where the travel mode is to walk, up to this one: 40 minutes. Beyond it a day would be all walking. */
export const LONG_WALK_MAX_METERS = 3000;
/** Up to this route distance a taxi is taken where that is the travel mode: far enough for most airports. */
export const TAXI_MAX_METERS = 50_000;
/** 4.5 km/h, an unhurried city pace. */
const WALK_METERS_PER_MIN = 75;
/** Getting to the station, buying a ticket and waiting for the next train or bus. */
const TRANSIT_OVERHEAD_MIN = 12;
/** The first 10 km run at metro/bus speed (25 km/h with stops), then regional rail speed (60 km/h), and beyond 50 km express trains (200 km/h). */
const TRANSIT_CITY_METERS = 10_000;
const TRANSIT_CITY_METERS_PER_MIN = 25_000 / 60;
const TRANSIT_REGIONAL_METERS_PER_MIN = 60_000 / 60;
const TRANSIT_EXPRESS_FROM_METERS = 50_000;
const TRANSIT_EXPRESS_METERS_PER_MIN = 200_000 / 60;
/** Taxi or car: finding the car and parking, then 30 km/h through town. */
const ROAD_OVERHEAD_MIN = 5;
const ROAD_METERS_PER_MIN = 30_000 / 60;

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

const routeMeters = (from: LatLng, to: LatLng) => Math.round(distanceMeters(from, to) * DETOUR);

/**
 * The mode of a Hop that has none of its own, from the travel mode that applies where it starts
 * (`travelModeFrom`). Short ones are always walked, and one too far for walking or a taxi goes by
 * transit; a car is there anyway, so it has no limit.
 */
export function suggestedHopMode(from: LatLng, to: LatLng, travelMode: HopMode): HopMode {
  const meters = routeMeters(from, to);
  if (meters <= WALK_MAX_METERS) return "walk";
  if (travelMode === "walk") return meters <= LONG_WALK_MAX_METERS ? "walk" : "transit";
  if (travelMode === "taxi") return meters <= TAXI_MAX_METERS ? "taxi" : "transit";
  return travelMode;
}

/** Estimates a Hop in the given mode. */
export function estimateHop(from: LatLng, to: LatLng, mode: HopMode): HopEstimate {
  const meters = routeMeters(from, to);
  return { mode, minutes: estimateMinutes(meters, mode), meters };
}

function estimateMinutes(meters: number, mode: HopMode): number {
  if (meters === 0) return 0;
  if (mode === "walk") return Math.ceil(meters / WALK_METERS_PER_MIN);
  if (mode === "taxi" || mode === "car") return Math.ceil(ROAD_OVERHEAD_MIN + meters / ROAD_METERS_PER_MIN);
  const cityMeters = Math.min(meters, TRANSIT_CITY_METERS);
  const regionalMeters = Math.min(meters, TRANSIT_EXPRESS_FROM_METERS) - cityMeters;
  const expressMeters = Math.max(0, meters - TRANSIT_EXPRESS_FROM_METERS);
  const minutes =
    TRANSIT_OVERHEAD_MIN +
    cityMeters / TRANSIT_CITY_METERS_PER_MIN +
    regionalMeters / TRANSIT_REGIONAL_METERS_PER_MIN +
    expressMeters / TRANSIT_EXPRESS_METERS_PER_MIN;
  return Math.ceil(minutes);
}
