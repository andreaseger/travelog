import type { Overview } from "../data/trip.ts";

// "Now" on a Trip is the time where the traveller is, not the device's clock (which may still be
// on home time, or anywhere): the time zone of the Destination of the Stop under way.

export type LocalNow = {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Minutes since midnight. */
  minutes: number;
};

const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timeZone: string | undefined) {
  const key = timeZone ?? "";
  let format = formats.get(key);
  if (!format) {
    const options = {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    } as const;
    try {
      format = new Intl.DateTimeFormat("en-CA", { ...options, timeZone });
    } catch {
      // An unknown zone name: the device's zone is the best guess.
      format = new Intl.DateTimeFormat("en-CA", options);
    }
    formats.set(key, format);
  }
  return format;
}

/** The date and time at `now` in `timeZone` (the device's zone when undefined). */
export function localNow(now: Date, timeZone?: string): LocalNow {
  const parts: Record<string, string> = {};
  for (const part of formatFor(timeZone).formatToParts(now)) parts[part.type] = part.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

type Stop = Overview["stops"][number];

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Whether the Leg from one Stop to the next has arrived; unknown without a selected Leg Option. */
function arrived(overview: Overview, from: Stop, to: Stop, now: Date): boolean {
  const leg = overview.legs.find((l) => l.fromStopId === from.id && l.toStopId === to.id);
  const last = leg?.selected?.segments.at(-1);
  if (!last) return false;
  const there = localNow(now, last.arriveTz);
  return (
    there.date > last.arriveDate ||
    (there.date === last.arriveDate && there.minutes >= minutesOf(last.arriveTime))
  );
}

/**
 * The time zone the traveller is in: the Destination's of the Stop under way, else Home's.
 *
 * Which Stop is under way depends on the date, which depends on the zone, so each Stop's dates
 * are checked against today in its own zone. On a Travel Day both Stops match: the departure
 * Stop's zone holds until the Leg's last Segment has arrived (all day when the Leg has no
 * selected Option). Outside every Stop the traveller is at Home, where every Trip starts and
 * ends; the first Destination's zone stands in if Home's is missing.
 */
export function tripTimeZone(overview: Overview, now = new Date()): string | undefined {
  const zoneOf = (stop: Stop) =>
    overview.destinations.find((d) => d.id === stop.destinationId)?.timeZone ?? overview.trip.homeTimeZone;
  const underWay = overview.stops.filter((stop) => {
    const today = localNow(now, zoneOf(stop)).date;
    return stop.arriveDate <= today && today <= stop.departDate;
  });
  let current = underWay[0];
  if (!current) return overview.trip.homeTimeZone || overview.destinations[0]?.timeZone || undefined;
  for (const next of underWay.slice(1)) {
    if (!arrived(overview, current, next, now)) break;
    current = next;
  }
  return zoneOf(current);
}

export type TripClock = LocalNow & { timeZone: string | undefined };

/** Today and the time of day where the traveller is (the device's clock before the Trip loads). */
export function tripClock(overview: Overview | undefined, now = new Date()): TripClock {
  const timeZone = overview && tripTimeZone(overview, now);
  return { ...localNow(now, timeZone), timeZone };
}
