import { schema } from "@travelog/domain/db";
import {
  addDays,
  daysBetween,
  minutesToTime,
  onRoute,
  SEGMENT_MODE_LABEL,
  selectedSegmentsByLeg,
  timeToMinutes,
} from "@travelog/domain/rules";
import { eq } from "drizzle-orm";
import { type Ctx, notFound } from "./core.ts";
import { getDayPlan } from "./days.ts";
import { shownNames } from "./settings.ts";
import { loadRoute, type Route } from "./trips.ts";

// The ICS feed: a secret calendar URL per Trip with the Segments of the route's selected Leg Options, the Stays'
// check-ins and check-outs and (unless switched off) the planned Visits and the titles of Days, so phone and watch calendars
// pick them up. Times stay local with a TZID
// per event, and every zone used gets a VTIMEZONE with its real offsets, so clients that don't know
// IANA names (Outlook) still place events correctly.

/** The Trip of an ICS token; an unknown or rotated token is a 404. */
export function tripIdForIcsToken(ctx: Pick<Ctx, "db">, token: string) {
  const row = ctx.db
    .select({ id: schema.trip.id })
    .from(schema.trip)
    .where(eq(schema.trip.icsToken, token))
    .get();
  if (!row) throw notFound("Calendar");
  return row.id;
}

type Event = {
  uid: string;
  stamp: string;
  summary: string;
  start: { date: string; time?: string | null; tz: string };
  end: { date: string; time?: string | null; tz: string };
  location?: string | null;
  geo?: { lat: number | null; lng: number | null };
  description: string[];
  confirmed: boolean;
  /** Doesn't make you busy: other appointments can lie on it. */
  free?: boolean;
};

/** The whole feed as iCalendar text (RFC 5545). */
export function tripCalendar(ctx: Pick<Ctx, "db">, tripId: string, baseUrl: string): string {
  const route = loadRoute(ctx.db, tripId);
  const host = new URL(baseUrl).hostname;
  const events: Event[] = [];

  const stopTz = new Map(
    route.stops.map((s) => [s.id, route.destinations.find((d) => d.id === s.destinationId)?.timeZone]),
  );
  for (const leg of route.legs.filter(onRoute(route.stops))) {
    for (const s of selectedSegmentsByLeg([leg], route.segments).get(leg.id) ?? []) {
      const option = route.options.find((o) => o.id === s.legOptionId)!;
      if (option.bookingStatus === "cancelled") continue;
      const service = [s.carrier, s.number].filter(Boolean).join(" ");
      const from = s.fromCode ? `${s.fromName} (${s.fromCode})` : s.fromName;
      const to = s.toCode ? `${s.toName} (${s.toCode})` : s.toName;
      events.push({
        uid: `segment-${s.id}@${host}`,
        stamp: s.updatedAt,
        summary: `${SEGMENT_MODE_LABEL[s.mode]}${service ? ` ${service}` : ""}: ${s.fromName} → ${s.toName}`,
        start: { date: s.departDate, time: s.departTime, tz: s.departTz },
        end: { date: s.arriveDate, time: s.arriveTime, tz: s.arriveTz },
        location: from,
        geo: { lat: s.fromLat, lng: s.fromLng },
        description: [
          service && `${service}`,
          `${from} → ${to}`,
          `Departs ${s.departDate} ${s.departTime} (${s.departTz}), arrives ${s.arriveDate} ${s.arriveTime} (${s.arriveTz})`,
          s.coach && `Coach: ${s.coach}`,
          s.seat && `Seat: ${s.seat}`,
          s.platform && `Platform: ${s.platform}`,
          s.bookingRef && `Booking reference: ${s.bookingRef}`,
          `Leg Option: ${option.title} (${option.bookingStatus === "noBooking" ? "no booking needed" : option.bookingStatus})`,
          s.notes,
        ].filter((line): line is string => Boolean(line)),
        confirmed: option.bookingStatus === "booked" || option.bookingStatus === "noBooking",
      });
    }
  }

  for (const stay of route.stays) {
    if (stay.bookingStatus === "cancelled") continue;
    const tz = stopTz.get(stay.stopId) ?? route.trip.homeTimeZone;
    const description = [
      stay.address,
      stay.bookingRef && `Booking reference: ${stay.bookingRef}`,
      `Check-in ${stay.checkInDate}${stay.checkInTime ? ` ${stay.checkInTime}` : ""}, check-out ${stay.checkOutDate}${stay.checkOutTime ? ` ${stay.checkOutTime}` : ""}`,
      `Booking Status: ${stay.bookingStatus}`,
    ].filter((line): line is string => Boolean(line));
    const common = {
      stamp: stay.updatedAt,
      location: stay.address ?? stay.name,
      geo: { lat: stay.lat, lng: stay.lng },
      description,
      confirmed: stay.bookingStatus === "booked",
    };
    events.push({
      ...common,
      uid: `stay-${stay.id}-check-in@${host}`,
      summary: `Check in: ${stay.name}`,
      start: { date: stay.checkInDate, time: stay.checkInTime, tz },
      end: timedEnd(stay.checkInDate, stay.checkInTime, tz),
    });
    events.push({
      ...common,
      uid: `stay-${stay.id}-check-out@${host}`,
      summary: `Check out: ${stay.name}`,
      start: { date: stay.checkOutDate, time: stay.checkOutTime, tz },
      end: timedEnd(stay.checkOutDate, stay.checkOutTime, tz),
    });
  }

  if (route.trip.icsVisits) events.push(...titleEvents(ctx, route, host), ...visitEvents(ctx, route, host));

  const zones = new Set<string>();
  for (const e of events) {
    if (e.start.time) zones.add(e.start.tz);
    if (e.end.time) zones.add(e.end.tz);
  }
  const startYear = Number(route.trip.startDate.slice(0, 4));
  const endYear = Number(route.trip.endDate.slice(0, 4));

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//Travelog//${host}//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    prop("X-WR-CALNAME", text(route.trip.name)),
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...[...zones].sort().flatMap((tz) => vtimezone(tz, startYear - 1, endYear + 1)),
    ...events.flatMap(vevent),
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** A Day with a title as an event on the whole day, above its Visits. */
function titleEvents(ctx: Pick<Ctx, "db">, { trip }: Route, host: string): Event[] {
  return ctx.db
    .select()
    .from(schema.dayPlan)
    .where(eq(schema.dayPlan.tripId, trip.id))
    .orderBy(schema.dayPlan.date)
    .all()
    .flatMap(({ id, date, title, updatedAt }) =>
      title && date >= trip.startDate && date <= trip.endDate
        ? [
            {
              uid: `day-${id}@${host}`,
              stamp: updatedAt,
              summary: title,
              start: { date, tz: trip.homeTimeZone },
              end: { date: addDays(date, 1), tz: trip.homeTimeZone },
              description: [],
              confirmed: true,
              free: true,
            },
          ]
        : [],
    );
}

/** The least a Visit takes in a calendar, in minutes: an event has to end after it starts. */
const SHORTEST = 15;

/**
 * The Visits at the times their Day Plans work out, in the time zone the traveller is in by then: on a
 * day that crosses into another, that of the last place reached. Skipped ones are left out. An Idea's
 * notes stay out like a Stay's.
 */
function visitEvents(ctx: Pick<Ctx, "db">, route: Route, host: string): Event[] {
  const local = shownNames(route);
  const zoneOfStop = (stop: Route["stops"][number] | undefined) =>
    route.destinations.find((d) => d.id === stop?.destinationId)?.timeZone;
  const dates = ctx.db
    .selectDistinct({ date: schema.planEntry.date })
    .from(schema.planEntry)
    .where(eq(schema.planEntry.tripId, route.trip.id))
    .orderBy(schema.planEntry.date)
    .all();
  return dates
    .filter(({ date }) => date >= route.trip.startDate && date <= route.trip.endDate)
    .flatMap(({ date }) => {
      // On a Travel Day it starts where you leave from.
      const leaving = route.stops.find((s) => s.arriveDate < date && date <= s.departDate);
      const arriving = route.stops.find((s) => s.arriveDate === date);
      const plan = getDayPlan(ctx, route.trip.id, date);
      const travels = plan.items.some((i) => i.kind === "segment" || i.kind === "arrival");
      let tz = zoneOfStop(leaving) ?? (travels ? undefined : zoneOfStop(arriving)) ?? route.trip.homeTimeZone;
      return plan.items.flatMap((item): Event[] => {
        if (item.kind === "segment" || item.kind === "arrival") tz = item.segment.arriveTz;
        if ("stay" in item) tz = zoneOfStop(route.stops.find((s) => s.id === item.stay.stopId)) ?? tz;
        if (item.kind !== "visit" || !item.entry.idea || item.entry.status === "skipped") return [];
        const { entry } = item;
        const idea = item.entry.idea;
        const name = local.idea(idea);
        const start = clockTime(date, item.arrive);
        const minutes = Math.max(SHORTEST, minutesFrom(start, clockTime(date, item.leave)));
        return [
          {
            uid: `visit-${entry.id}@${host}`,
            stamp: entry.updatedAt > idea.updatedAt ? entry.updatedAt : idea.updatedAt,
            summary: idea.name,
            start: { ...start, tz },
            end: { ...later(start, minutes), tz },
            location: idea.address ?? idea.name,
            geo: { lat: idea.lat, lng: idea.lng },
            description: [name, item.anchor ? null : "The time is an estimate."].filter(
              (line): line is string => Boolean(line),
            ),
            confirmed: item.anchor !== null || entry.status === "done",
            free: true,
          },
        ];
      });
    });
}

/** A Day Plan's "00:20+1" as the date and time it is. */
function clockTime(date: string, at: string) {
  const [time, days = "0"] = at.split("+") as [string, string?];
  return { date: addDays(date, Number(days)), time };
}

type ClockTime = ReturnType<typeof clockTime>;

const minutesFrom = (a: ClockTime, b: ClockTime) =>
  daysBetween(a.date, b.date) * 24 * 60 + timeToMinutes(b.time) - timeToMinutes(a.time);

const later = (at: ClockTime, minutes: number) =>
  clockTime(at.date, minutesToTime(timeToMinutes(at.time) + minutes));

/** An event an hour long, or a whole day when no time is known. */
function timedEnd(date: string, time: string | null, tz: string) {
  if (!time) return { date: addDays(date, 1), tz };
  return { ...later({ date, time }, 60), tz };
}

function vevent(e: Event): string[] {
  const out = [
    "BEGIN:VEVENT",
    prop("UID", e.uid),
    prop("DTSTAMP", utcStamp(e.stamp)),
    prop("LAST-MODIFIED", utcStamp(e.stamp)),
    dateProp("DTSTART", e.start),
    dateProp("DTEND", e.end),
    prop("SUMMARY", text(e.summary)),
  ];
  if (e.location) out.push(prop("LOCATION", text(e.location)));
  if (e.geo?.lat != null && e.geo.lng != null) out.push(prop("GEO", `${e.geo.lat};${e.geo.lng}`));
  if (e.description.length) out.push(prop("DESCRIPTION", text(e.description.join("\n"))));
  out.push(
    prop("STATUS", e.confirmed ? "CONFIRMED" : "TENTATIVE"),
    `TRANSP:${e.free ? "TRANSPARENT" : "OPAQUE"}`,
    "END:VEVENT",
  );
  return out;
}

const prop = (name: string, value: string) => `${name}:${value}`;

function dateProp(name: string, at: { date: string; time?: string | null; tz: string }) {
  const day = at.date.replaceAll("-", "");
  if (!at.time) return `${name};VALUE=DATE:${day}`;
  return `${name};TZID=${at.tz}:${day}T${at.time.replace(":", "")}00`;
}

/** "2027-04-01T08:30:00.000Z" (or SQLite's "2027-04-01 08:30:00") → "20270401T083000Z". */
function utcStamp(iso: string) {
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  return `${d.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
}

/** TEXT value escaping (RFC 5545 §3.3.11). */
function text(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets without splitting a UTF-8 character (RFC 5545 §3.1). */
function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + bytes > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

// VTIMEZONE: the zone's real UTC offsets from the year before the Trip to the year after it, found by
// asking Intl for the offset day by day and narrowing each change down to the minute.

function offsetMinutes(tz: string, at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const local = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((local - Math.floor(at / 1000) * 1000) / 60_000);
}

function formatOffset(minutes: number) {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}${String(abs % 60).padStart(2, "0")}`;
}

function localStamp(utcMs: number, offset: number) {
  return new Date(utcMs + offset * 60_000).toISOString().replace(/[-:]/g, "").slice(0, 15);
}

export function vtimezone(tz: string, fromYear: number, toYear: number): string[] {
  const start = Date.UTC(fromYear, 0, 1);
  const end = Date.UTC(toYear + 1, 0, 1);
  const DAY = 86_400_000;
  const changes: { at: number; from: number; to: number }[] = [];
  let previous = offsetMinutes(tz, start);
  for (let t = start + DAY; t <= end; t += DAY) {
    const current = offsetMinutes(tz, t);
    if (current === previous) continue;
    let lo = t - DAY;
    let hi = t;
    while (hi - lo > 60_000) {
      const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
      if (offsetMinutes(tz, mid) === previous) lo = mid;
      else hi = mid;
    }
    changes.push({ at: hi, from: previous, to: current });
    previous = current;
  }
  const initial = offsetMinutes(tz, start);
  const standard = Math.min(initial, ...changes.map((c) => c.to));
  const observance = (at: number, from: number, to: number) => {
    const kind = to > standard ? "DAYLIGHT" : "STANDARD";
    return [
      `BEGIN:${kind}`,
      `DTSTART:${localStamp(at, from)}`,
      `TZOFFSETFROM:${formatOffset(from)}`,
      `TZOFFSETTO:${formatOffset(to)}`,
      `END:${kind}`,
    ];
  };
  return [
    "BEGIN:VTIMEZONE",
    `TZID:${tz}`,
    ...observance(start, initial, initial),
    ...changes.flatMap((c) => observance(c.at, c.from, c.to)),
    "END:VTIMEZONE",
  ];
}
