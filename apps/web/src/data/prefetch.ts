import type { QueryClient } from "@tanstack/react-query";
import { stopOn, todayIso } from "../features/TripFrame.tsx";
import { allIdeasQuery } from "./allIdeas.ts";
import { destinationQuery, ideasQuery, inboxQuery } from "./board.ts";
import { dayQuery } from "./day.ts";
import { documentsQuery } from "./documents.ts";
import { keepPlaces } from "./places.ts";
import { stopQuery, todosQuery } from "./route.ts";
import { ratesQuery } from "./settings.ts";
import { mapLayers } from "../lib/mapLayers.ts";
import { transitLinesQuery } from "./transit.ts";
import { overviewQuery, type Overview } from "./trip.ts";

const LAST_TRIP = "travelog:lastTrip";
/** Opening a Trip again within this time doesn't fetch the offline copy again. */
const PREFETCH_EVERY_MS = 10 * 60 * 1000;
const lastPrefetch = new Map<string, number>();

/** Remembers the Trip opened last: sharing to the app saves into it. */
export function rememberTrip(tripId: string) {
  try {
    localStorage.setItem(LAST_TRIP, tripId);
  } catch {
    // Storage blocked: the share target then picks the first Trip.
  }
}

/** Signing out: the share target no longer knows a Trip on this device. */
export function forgetLastTrip() {
  try {
    localStorage.removeItem(LAST_TRIP);
  } catch {
    // Storage blocked: nothing was remembered.
  }
}

export function lastTripId(): string | null {
  try {
    return localStorage.getItem(LAST_TRIP);
  } catch {
    return null;
  }
}

function shiftIso(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The Day Plans the phone keeps offline: today ± 2 days and the rest of the current Stop. Before
 * or after the Trip, "today" is its first or last day.
 */
export function offlineDates(
  dates: readonly string[],
  today: string,
  stop: { arriveDate: string; departDate: string } | undefined,
): string[] {
  if (!dates.length) return [];
  const first = dates[0]!;
  const last = dates.at(-1)!;
  const anchor = today < first ? first : today > last ? last : today;
  const from = shiftIso(anchor, -2);
  const to = stop && stop.departDate > shiftIso(anchor, 2) ? stop.departDate : shiftIso(anchor, 2);
  return dates.filter((d) => d >= from && d <= to);
}

/**
 * Loads what the phone needs offline when a Trip is opened: the Day Plans around today, the
 * current Stop, the Trip's Ideas and all others, To-dos, Inbox and list of Documents (their files: documentFiles.ts),
 * and the exchange rates. Cached queries are only
 * refetched when stale. Place details come along from our server; map tiles stay
 * once seen (the service worker keeps them).
 */
export function prefetchForOffline(client: QueryClient, tripId: string, overview: Overview) {
  const now = Date.now();
  if (now - (lastPrefetch.get(tripId) ?? 0) < PREFETCH_EVERY_MS) return;
  lastPrefetch.set(tripId, now);
  const today = todayIso(overview);
  const stop = stopOn(overview, today);
  const dates = offlineDates(
    overview.days.map((d) => d.date),
    today,
    stop,
  );
  const queries = [
    ...dates.map((date) => client.prefetchQuery(dayQuery(tripId, date))),
    client.prefetchQuery(ideasQuery(tripId)),
    client.prefetchQuery(allIdeasQuery),
    client.prefetchQuery(todosQuery(tripId)),
    client.prefetchQuery(inboxQuery(tripId)),
    client.prefetchQuery(documentsQuery(tripId)),
    client.prefetchQuery(ratesQuery),
  ];
  if (stop) {
    queries.push(
      client.prefetchQuery(stopQuery(tripId, stop.id)),
      client.prefetchQuery(destinationQuery(tripId, stop.destinationId)),
      ...(mapLayers().transport ? [client.prefetchQuery(transitLinesQuery(tripId, stop.destinationId))] : []),
      keepPlaces(client, tripId, stop.destinationId).catch(() => {}),
    );
  }
  return Promise.all(queries);
}

/** For the Trip route's loader: the overview first (the page needs it), the rest in the background. */
export async function loadTrip(client: QueryClient, tripId: string) {
  rememberTrip(tripId);
  const overview = await client.ensureQueryData(overviewQuery(tripId));
  void prefetchForOffline(client, tripId, overview);
  return overview;
}
