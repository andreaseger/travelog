// Recreates Trips exported from TREK, to develop and test with real amounts of data:
//   bun apps/server/scripts/seed-trek.ts --user <email or user id> [--db path] [--dir .data/trek]
// Running it again replaces the Trips it made before (same ids); other Trips are never touched.
//
// The exports are personal, so they live in `.data/trek` (gitignored), three files per Trip:
//   <name>.summary.json  what TREK's MCP tool `get_trip_summary` returns
//   <name>.places.json   what `list_places` returns
//   <name>.route.json    the part TREK doesn't have: Destinations and Stops (see TrekRoute)

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { schema, openDb } from "@travelog/domain/db";
import { guessCategory } from "@travelog/domain/rules";
import { type IdeaCategory, type SegmentMode, user } from "@travelog/domain/schema";
import { eq } from "drizzle-orm";
import type { Principal } from "../src/auth/principal.ts";
import { loadConfig } from "../src/config.ts";
import type { Ctx } from "../src/services/core.ts";
import { createDestination, createStop } from "../src/services/route.ts";
import { createTrip, deleteTrip } from "../src/services/trips.ts";

type TrekRoute = {
  name: string;
  home: string;
  homeTimeZone: string;
  /** A Trip that is over: what TREK still calls pending was booked, and its Visits are done. */
  past: boolean;
  destinations: {
    name: string;
    localName: string;
    lang: string;
    countryCode: string;
    timeZone: string;
    lat: number;
    lng: number;
    /** A Day Trip: the Destination it starts from. */
    base?: string;
  }[];
  stops: { destination: string; arrive: string; depart: string }[];
};
type TrekPlace = {
  id: number;
  name: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  duration_minutes: number | null;
  description: string | null;
  notes: string | null;
  website: string | null;
  google_place_id: string | null;
  category_name: string | null;
};
type TrekEndpoint = {
  role: string;
  name: string;
  code: string | null;
  lat: number | null;
  lng: number | null;
  timezone: string | null;
  local_date: string | null;
  local_time: string | null;
};
type TrekSummary = {
  trip: { start_date: string; end_date: string; currency: string };
  days: {
    date: string;
    title: string | null;
    assignments: {
      order_index: number;
      assignment_time: string | null;
      notes: string | null;
      place: { id: number } | null;
    }[];
  }[];
  accommodations: {
    place_id: number;
    place_name: string;
    place_address: string | null;
    place_lat: number | null;
    place_lng: number | null;
    check_in: string | null;
    check_out: string | null;
    confirmation: string | null;
  }[];
  reservations: {
    type: string;
    title: string;
    notes: string | null;
    confirmation_number: string | null;
    reservation_time: string | null;
    reservation_end_time: string | null;
    endpoints: TrekEndpoint[];
  }[];
  todos: { name: string; description: string | null }[];
};

const MODES: Record<string, SegmentMode> = {
  flight: "flight",
  train: "train",
  bus: "bus",
  ferry: "ferry",
  car: "car",
};
const CATEGORIES: Record<string, IdeaCategory> = {
  Restaurant: "food",
  "Bar/Cafe": "cafe",
  Shopping: "shopping",
  Hotel: "stay",
  Nature: "park",
};
/** TREK's categories are coarse or missing, so the name decides first. */
const NAME_HINTS: [RegExp, IdeaCategory][] = [
  [/\b(temple|shrine|monastery|mosque|pagoda|taisha|jingu)\b|-(ji|dera)\b/i, "temple"],
  [/\b(museum|gallery|palace|castle)\b/i, "museum"],
  [/\b(coffee|cafe|café|tea ?house|teahouse)\b/i, "cafe"],
  [/\b(ramen|sushi|restaurant|onigiri|duck|dim sum|soba|udon|izakaya|mandu)\b/i, "food"],
  [/\b(market|store|mall|camera|shopping|electronics)\b/i, "shopping"],
  [/\bbeach\b/i, "beach"],
  [/\b(scuba|diving)\b/i, "diving"],
  [/\b(mount|mt\.?|hike|hiking|trail)\b/i, "hike"],
  [/\b(tower|observatory|observation|skywalk|sky)\b/i, "viewpoint"],
  [/\b(park|garden|forest|lake|falls)\b/i, "park"],
];
function categoryOf(place: TrekPlace): IdeaCategory {
  return (
    NAME_HINTS.find(([pattern]) => pattern.test(place.name))?.[1] ??
    CATEGORIES[place.category_name ?? ""] ??
    guessCategory(null, [])
  );
}

/** Metres, good enough to pick the nearest Destination. */
function distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const x = (a.lng - b.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(x, a.lat - b.lat) * 111_320;
}

const join2 = (...parts: (string | null | undefined)[]) => [...new Set(parts.filter(Boolean))].join("\n\n");

function seedTrekTrip(ctx: Ctx, key: string, route: TrekRoute, summary: TrekSummary, places: TrekPlace[]) {
  const { db } = ctx;
  const tripId = `trek-${key}-${ctx.principal.userId}`;
  if (db.select().from(schema.trip).where(eq(schema.trip.id, tripId)).get()) deleteTrip(ctx, tripId, "owner");
  createTrip(ctx, {
    id: tripId,
    name: route.name,
    startDate: summary.trip.start_date,
    endDate: summary.trip.end_date,
    homeName: route.home,
    homeTimeZone: route.homeTimeZone,
    currency: summary.trip.currency,
  });

  const destinationIds = new Map<string, string>();
  // Bases first: a Day Trip points at one.
  for (const { base, ...d } of route.destinations.toSorted((a, b) => +!!a.base - +!!b.base)) {
    const row = createDestination(ctx, tripId, {
      ...d,
      baseDestinationId: base ? destinationIds.get(base) : undefined,
    });
    destinationIds.set(d.name, row.id);
  }
  const stops = route.stops.map((s) =>
    createStop(ctx, tripId, {
      destinationId: destinationIds.get(s.destination)!,
      arriveDate: s.arrive,
      departDate: s.depart,
    }),
  );

  // Stays: only those with a night range that fits a Stop. The rest were placeholders over the whole
  // Trip ("which area to stay in"); their places stay on the board as Ideas.
  const stayPlaces = new Set<number>();
  for (const a of summary.accommodations) {
    const stop = stops.find(
      (s) => a.check_in && a.check_out && a.check_in >= s.arriveDate && a.check_out <= s.departDate,
    );
    if (!stop) continue;
    stayPlaces.add(a.place_id);
    const placeId = places.find((p) => p.id === a.place_id)?.google_place_id;
    db.insert(schema.stay)
      .values({
        stopId: stop.id,
        name: a.place_name,
        address: a.place_address,
        placeRef: placeId ? `google:${placeId}` : null,
        lat: a.place_lat,
        lng: a.place_lng,
        coordsFetchedAt: placeId ? new Date().toISOString() : null,
        checkInDate: a.check_in!,
        checkOutDate: a.check_out!,
        checkInTime: "14:00",
        checkOutTime: "10:00",
        bookingStatus: a.confirmation || route.past ? "booked" : "planned",
        bookingRef: a.confirmation,
      })
      .run();
  }

  // Legs exist already (one between each pair of Stops); bookings become their Leg Options.
  const legs = db.select().from(schema.leg).where(eq(schema.leg.tripId, tripId)).all();
  let skipped = 0;
  for (const r of summary.reservations) {
    const mode = MODES[r.type];
    if (!mode) continue;
    const from = r.endpoints.find((e) => e.role === "from");
    const to = r.endpoints.find((e) => e.role === "to");
    const [departDate, departTime] = (r.reservation_time ?? "").split(/[T ]/);
    const [endDate, endTime] = (r.reservation_end_time ?? "").split(/[T ]/);
    const arriveDate = to?.local_date ?? endDate;
    const arriveTime = to?.local_time ?? endTime;
    // The Leg into the Stop reached that day, or the one Home after the last Stop.
    const after = stops.find((s) => s.arriveDate === arriveDate);
    const leg = legs.find((l) =>
      after ? l.toStopId === after.id : l.toStopId === null && departDate === stops.at(-1)!.departDate,
    );
    if (!leg || !from || !to || !departDate || !departTime || !arriveDate || !arriveTime) {
      skipped++;
      continue;
    }
    const zone = (stopId: string | null) => {
      const stop = stops.find((s) => s.id === stopId);
      const name = route.stops[stops.indexOf(stop!)]?.destination;
      return route.destinations.find((d) => d.name === name)?.timeZone ?? route.homeTimeZone;
    };
    const status = r.confirmation_number || route.past ? "booked" : "planned";
    const option = db
      .insert(schema.legOption)
      .values({
        legId: leg.id,
        title: r.title,
        titleCustom: true,
        mode,
        bookingStatus: status,
        notes: r.notes ?? "",
      })
      .returning()
      .get();
    db.insert(schema.segment)
      .values({
        legOptionId: option.id,
        mode,
        fromName: from.name,
        fromCode: from.code,
        fromLat: from.lat,
        fromLng: from.lng,
        toName: to.name,
        toCode: to.code,
        toLat: to.lat,
        toLng: to.lng,
        departDate,
        departTime,
        departTz: from.timezone ?? zone(leg.fromStopId),
        arriveDate,
        arriveTime,
        arriveTz: to.timezone ?? zone(leg.toStopId),
        bookingRef: r.confirmation_number,
      })
      .run();
    db.update(schema.leg).set({ selectedOptionId: option.id }).where(eq(schema.leg.id, leg.id)).run();
  }

  // Ideas: the same place twice in TREK (once per day it was on) is one Idea with several Visits.
  const ideaIds = new Map<string, string>();
  const ideaOfPlace = new Map<number, string>();
  for (const p of places) {
    if (stayPlaces.has(p.id)) continue;
    const same = p.google_place_id ?? p.name;
    let ideaId = ideaIds.get(same);
    if (!ideaId) {
      const spot = p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null;
      const nearest = spot
        ? route.destinations.toSorted((a, b) => distance(a, spot) - distance(b, spot))[0]!
        : route.destinations[0]!;
      ideaId = crypto.randomUUID();
      db.insert(schema.idea)
        .values({
          id: ideaId,
          destinationId: destinationIds.get(nearest.name)!,
          name: p.name,
          category: categoryOf(p),
          durationMin: p.duration_minutes ?? 60,
          placeRef: p.google_place_id ? `google:${p.google_place_id}` : null,
          lat: spot?.lat ?? null,
          lng: spot?.lng ?? null,
          coordsFetchedAt: p.google_place_id && spot ? new Date().toISOString() : null,
          address: p.address,
          notes: join2(p.description, p.notes),
          links: p.website ? [p.website] : [],
        })
        .run();
      ideaIds.set(same, ideaId);
    }
    ideaOfPlace.set(p.id, ideaId);
  }

  let visits = 0;
  for (const day of summary.days) {
    if (day.title) {
      db.insert(schema.dayPlan).values({ tripId, date: day.date, notes: day.title }).run();
    }
    const seen = new Set<string>();
    let position = 0;
    for (const a of day.assignments.toSorted((x, y) => x.order_index - y.order_index)) {
      const ideaId = a.place && ideaOfPlace.get(a.place.id);
      if (!ideaId || seen.has(ideaId)) continue;
      seen.add(ideaId);
      db.insert(schema.planEntry)
        .values({
          tripId,
          date: day.date,
          position: position++,
          ideaId,
          anchorTime: a.assignment_time?.slice(0, 5) ?? null,
          status: route.past ? "done" : "planned",
        })
        .run();
      visits++;
    }
  }
  for (const t of summary.todos) {
    db.insert(schema.todo)
      .values({ tripId, title: t.name, notes: t.description ?? "" })
      .run();
  }
  return { tripId, stops: stops.length, stays: stayPlaces.size, ideas: ideaIds.size, visits, skipped };
}

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { user: { type: "string" }, db: { type: "string" }, dir: { type: "string" } },
});
if (!values.user) {
  console.error(
    "Usage: bun apps/server/scripts/seed-trek.ts --user <email or user id> [--db path] [--dir path]",
  );
  process.exit(1);
}
const config = loadConfig();
const db = openDb(values.db ?? config.DATABASE_PATH, config.MIGRATIONS_DIR);
const owner = db
  .select()
  .from(user)
  .where(eq(values.user.includes("@") ? user.email : user.id, values.user))
  .get();
if (!owner) {
  console.error(`No user ${values.user} yet: sign in once, then run this again.`);
  process.exit(1);
}
const principal: Principal = {
  kind: "user",
  userId: owner.id,
  name: "TREK import",
  canWrite: true,
  canDelete: true,
};
const dir = values.dir ?? ".data/trek";
const read = <T>(file: string): T => JSON.parse(readFileSync(join(dir, file), "utf8"));
for (const file of readdirSync(dir).filter((f) => f.endsWith(".route.json"))) {
  const key = file.replace(".route.json", "");
  const result = seedTrekTrip(
    { db, principal },
    key,
    read<TrekRoute>(file),
    read<TrekSummary>(`${key}.summary.json`),
    read<{ places: TrekPlace[] }>(`${key}.places.json`).places,
  );
  console.log(key, result);
}
