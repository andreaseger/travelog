import { schema } from "@travelog/domain/db";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Ctx } from "./core.ts";
import { getDayPlan } from "./days.ts";
import { loadRoute, routeDays } from "./trips.ts";

// KML for Google My Maps: one Folder per Day or per Destination, which My Maps imports as layers.
// Only Ideas with coordinates become placemarks. Names are English plus local script; descriptions
// carry the notes and a Google Maps link.

export type KmlGrouping = "day" | "destination";

type Place = {
  name: string;
  localName: string | null;
  lat: number | null;
  lng: number | null;
  placeRef: string | null;
  address: string | null;
  notes: string;
};

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "Seoul (서울)", or just the name when there is no different local name. */
function bilingual(name: string, localName: string | null) {
  return localName && localName !== name ? `${name} (${localName})` : name;
}

/** A Google Maps link: by place id for Google places, else by coordinates. */
export function googleMapsUrl(place: Pick<Place, "name" | "lat" | "lng" | "placeRef">) {
  const url = new URL("https://www.google.com/maps/search/?api=1");
  const googleId = place.placeRef?.startsWith("google:") ? place.placeRef.slice("google:".length) : null;
  if (googleId) {
    url.searchParams.set("query", place.name);
    url.searchParams.set("query_place_id", googleId);
  } else {
    url.searchParams.set("query", `${place.lat},${place.lng}`);
  }
  return url.toString();
}

function placemark(place: Place, label: string, extra: string[] = []) {
  const html = [
    ...extra.map(escapeXml),
    place.address && escapeXml(place.address),
    place.notes && escapeXml(place.notes).replace(/\r?\n/g, "<br>"),
    `<a href="${escapeXml(googleMapsUrl(place))}">Open in Google Maps</a>`,
  ]
    .filter(Boolean)
    .join("<br><br>");
  return [
    "<Placemark>",
    `<name>${escapeXml(label)}</name>`,
    `<description>${escapeXml(html)}</description>`,
    `<Point><coordinates>${place.lng},${place.lat},0</coordinates></Point>`,
    "</Placemark>",
  ].join("");
}

const folder = (name: string, placemarks: string[]) =>
  `<Folder><name>${escapeXml(name)}</name>${placemarks.join("")}</Folder>`;

const located = <T extends { lat: number | null; lng: number | null }>(p: T) =>
  p.lat != null && p.lng != null;

/** The Trip as a KML document, grouped by Day (Visits in Day Plan order) or by Destination (Ideas). */
export function tripKml(ctx: Ctx, tripId: string, by: KmlGrouping): string {
  const route = loadRoute(ctx.db, tripId);
  const folders = by === "day" ? dayFolders(ctx, tripId, route) : destinationFolders(ctx, route);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    "<Document>",
    `<name>${escapeXml(route.trip.name)}</name>`,
    ...folders,
    "</Document>",
    "</kml>",
  ].join("\n");
}

type Route = ReturnType<typeof loadRoute>;

function destinationFolders(ctx: Ctx, route: Route) {
  const ideas = route.destinations.length
    ? ctx.db
        .select()
        .from(schema.idea)
        .where(
          and(
            inArray(
              schema.idea.destinationId,
              route.destinations.map((d) => d.id),
            ),
            isNotNull(schema.idea.lat),
            isNotNull(schema.idea.lng),
          ),
        )
        .orderBy(asc(schema.idea.name))
        .all()
    : [];
  // Route order: by first Stop; Day Trips and Stopovers (no Stop) after, by name.
  const firstStop = new Map<string, number>();
  route.stops.forEach((s, i) => {
    if (!firstStop.has(s.destinationId)) firstStop.set(s.destinationId, i);
  });
  const ordered = [...route.destinations].sort(
    (a, b) =>
      (firstStop.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (firstStop.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name),
  );
  return ordered.flatMap((d) => {
    const own = ideas.filter((i) => i.destinationId === d.id);
    if (own.length === 0) return [];
    const marks = own.map((idea) =>
      placemark(idea, bilingual(idea.name, idea.localName), [`${idea.category} · ${idea.priority}`]),
    );
    return [folder(bilingual(d.name, d.localName), marks)];
  });
}

function dayFolders(ctx: Ctx, tripId: string, route: Route) {
  const datesWithVisits = new Set(
    ctx.db
      .selectDistinct({ date: schema.planEntry.date })
      .from(schema.planEntry)
      .where(and(eq(schema.planEntry.tripId, tripId), eq(schema.planEntry.kind, "visit")))
      .all()
      .map((r) => r.date),
  );
  const destinationOfStop = new Map(
    route.stops.map((s) => [s.id, route.destinations.find((d) => d.id === s.destinationId)!]),
  );
  return routeDays(route).flatMap((day) => {
    if (!datesWithVisits.has(day.date)) return [];
    const plan = getDayPlan(ctx, tripId, day.date);
    const visits = plan.items.flatMap((item) =>
      item.kind === "visit" && item.entry.status !== "skipped" && item.entry.idea && located(item.entry.idea)
        ? [item]
        : [],
    );
    if (visits.length === 0) return [];
    const where = day.stopIds.map((id) => destinationOfStop.get(id)?.name).filter(Boolean);
    const name = [`Day ${day.dayNumber}`, day.date, ...(where.length ? [where.join(" → ")] : [])].join(" · ");
    const marks = visits.map((item, i) => {
      const idea = item.entry.idea!;
      const when = item.anchor ? `At ${item.anchor}` : `About ${item.arrive}`;
      return placemark(idea, `${i + 1}. ${bilingual(idea.name, idea.localName)}`, [when]);
    });
    return [folder(name, marks)];
  });
}
