import { schema } from "@travelog/domain/db";
import { estimateHop } from "@travelog/domain/rules";
import type { HopMode } from "@travelog/domain/schema";
import { sql } from "drizzle-orm";
import { timeZoneAt } from "../integrations/timezone.ts";
import { IntegrationError, type RoutePair, type RoutesProvider } from "../integrations/types.ts";
import type { Ctx } from "./core.ts";
import { getDayPlan, type RouteMiss } from "./days.ts";

// Fills the route cache with travel times from the routes provider for the Hops of one Day Plan
// that have no fresh cached route (missing, or older than a year). Where the provider has no route
// in that mode (no walking data in Korea, no transit at night…), the distance estimate is cached
// instead, so the same pair isn't asked again.

const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * MINUTE;
/** Google has transit timetables up to 100 days ahead; keep a margin. */
const TRANSIT_HORIZON = 90 * 24 * 60 * MINUTE;

/** Fetches and caches the missing routes of a Day Plan; returns how many pairs were asked. */
export async function fillDayRoutes(
  ctx: Ctx,
  routes: RoutesProvider,
  tripId: string,
  date: string,
  now = new Date(),
): Promise<number> {
  const misses = new Map<string, RouteMiss>();
  const plan = getDayPlan(ctx, tripId, date, {
    onRouteMiss: (m) => misses.set(`${m.fromKey}|${m.toKey}|${m.mode}`, m),
  });
  if (misses.size === 0) return 0;

  const byMode = new Map<HopMode, RouteMiss[]>();
  for (const miss of misses.values()) byMode.set(miss.mode, [...(byMode.get(miss.mode) ?? []), miss]);

  const fetchedAt = now.toISOString();
  for (const [mode, list] of byMode) {
    const pairs: RoutePair[] = list.map((m) => ({
      from: m.from,
      to: m.to,
      departAt: mode === "transit" ? transitDeparture(date, plan.start, m.from, now) : undefined,
    }));
    const results = await routes.durations(pairs, mode);
    const rows = list.map((m, i) => {
      const found = results[i];
      const estimate = estimateHop(m.from, m.to, mode);
      return {
        fromKey: m.fromKey,
        toKey: m.toKey,
        mode,
        minutes: found?.minutes ?? estimate.minutes,
        meters: found ? found.meters : estimate.meters,
        source: found ? ("google" as const) : ("estimate" as const),
        fetchedAt,
      };
    });
    ctx.db
      .insert(schema.routeCache)
      .values(rows)
      .onConflictDoUpdate({
        target: [schema.routeCache.fromKey, schema.routeCache.toKey, schema.routeCache.mode],
        set: {
          minutes: sql`excluded.minutes`,
          meters: sql`excluded.meters`,
          source: sql`excluded.source`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      })
      .run();
  }
  return misses.size;
}

/** After "quota exceeded" the provider is left alone this long: estimates are shown meanwhile. */
const QUOTA_PAUSE_MS = 60 * MINUTE;
const pausedUntil = new WeakMap<RoutesProvider, number>();

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Starts filling a day's routes and waits at most `timeoutMs` for it. A slow provider never holds
 * up the Day Plan: the fill finishes in the background and the next request reads the cache.
 * Errors are logged, never thrown: the distance estimate stays as the fallback.
 */
export async function refreshDayRoutes(
  ctx: Ctx,
  routes: RoutesProvider | null,
  tripId: string,
  date: string,
  timeoutMs: number,
): Promise<void> {
  if (!routes || Date.now() < (pausedUntil.get(routes) ?? 0)) return;
  const key = `${tripId}|${date}`;
  let running = inFlight.get(key);
  if (!running) {
    running = fillDayRoutes(ctx, routes, tripId, date)
      .catch((err) => {
        const quota = err instanceof IntegrationError && err.upstreamStatus === 429;
        if (quota) pausedUntil.set(routes, Date.now() + QUOTA_PAUSE_MS);
        const [line] = (err as Error).message.split("\n");
        console.error(`Routes for ${date}: ${line}${quota ? " (paused for an hour)" : ""}`);
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, running);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([running, new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
}

/**
 * When to ask for transit times: the Day's start on its own date, local to the place. Outside
 * Google's timetable window (the past, or months ahead) the same weekday and time in the coming
 * days is used instead, which has the same kind of service.
 */
export function transitDeparture(
  date: string,
  time: string,
  at: { lat: number; lng: number },
  now: Date,
): Date {
  const zone = timeZoneAt(at.lat, at.lng) ?? "UTC";
  const wanted = zonedTime(date, time.slice(0, 5), zone);
  const earliest = now.getTime() + 60 * MINUTE;
  if (wanted.getTime() >= earliest && wanted.getTime() <= now.getTime() + TRANSIT_HORIZON) return wanted;
  const weeks = Math.ceil((earliest - wanted.getTime()) / WEEK);
  return new Date(wanted.getTime() + weeks * WEEK);
}

/** The instant a local date and "HH:MM" happen in a zone. */
export function zonedTime(date: string, time: string, zone: string): Date {
  const asUtc = new Date(`${date}T${time}:00Z`);
  return new Date(asUtc.getTime() - offsetMinutes(asUtc, zone) * MINUTE);
}

function offsetMinutes(at: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const local = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return Math.round((local - at.getTime()) / MINUTE);
}
