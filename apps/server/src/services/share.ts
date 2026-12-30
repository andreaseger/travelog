import { schema } from "@travelog/domain/db";
import { nightsOf, outingText, shownPicture } from "@travelog/domain/rules";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { type Ctx, notFound } from "./core.ts";
import { getDayPlan } from "./days.ts";
import { outingsOf } from "./nearness.ts";
import { dayPictures, stopPictures } from "./pictures.ts";
import { shownNames } from "./settings.ts";
import { dayTitles, legView, loadRoute, routeDays } from "./trips.ts";

// The read-only view behind a Share link, for family and friends without an account. Every field is
// picked explicitly, so a column added later stays private until someone decides to show it. Hidden:
// booking references, tickets and attachments, prices, seats, coaches, platforms, Stay addresses,
// notes and links (they often hold room numbers and confirmation codes), and the change history.

/** The Trip behind an active Share link; a revoked or unknown token is a 404. */
export function tripIdForShareToken(ctx: Pick<Ctx, "db">, token: string) {
  const row = ctx.db
    .select({ id: schema.trip.id })
    .from(schema.trip)
    .where(eq(schema.trip.shareToken, token))
    .get();
  if (!row) throw notFound("Trip");
  return row.id;
}

type SegmentRow = typeof schema.segment.$inferSelect;
type StayRow = typeof schema.stay.$inferSelect;

function publicSegment(s: SegmentRow) {
  return {
    id: s.id,
    mode: s.mode,
    carrier: s.carrier,
    number: s.number,
    fromName: s.fromName,
    fromCode: s.fromCode,
    fromLat: s.fromLat,
    fromLng: s.fromLng,
    toName: s.toName,
    toCode: s.toCode,
    toLat: s.toLat,
    toLng: s.toLng,
    departDate: s.departDate,
    departTime: s.departTime,
    departTz: s.departTz,
    arriveDate: s.arriveDate,
    arriveTime: s.arriveTime,
    arriveTz: s.arriveTz,
    stopoverDestinationId: s.stopoverDestinationId,
  };
}

function publicStay(s: StayRow) {
  return {
    id: s.id,
    name: s.name,
    lat: s.lat,
    lng: s.lng,
    checkInDate: s.checkInDate,
    checkOutDate: s.checkOutDate,
  };
}

/** Route, dates and map data of a shared Trip. */
export function sharedOverview(ctx: Pick<Ctx, "db">, tripId: string) {
  const route = loadRoute(ctx.db, tripId);
  const { trip } = route;
  const local = shownNames(route);
  const live = route.stays.filter((s) => s.bookingStatus !== "cancelled");
  const visits = ctx.db
    .select({
      entryId: schema.planEntry.id,
      date: schema.planEntry.date,
      ideaId: schema.idea.id,
      name: schema.idea.name,
      localName: schema.idea.localName,
      localNameHidden: schema.idea.localNameHidden,
      destinationId: schema.idea.destinationId,
      category: schema.idea.category,
      lat: schema.idea.lat,
      lng: schema.idea.lng,
    })
    .from(schema.planEntry)
    .innerJoin(schema.idea, eq(schema.idea.id, schema.planEntry.ideaId))
    .where(and(eq(schema.planEntry.tripId, tripId), isNotNull(schema.idea.lat), isNotNull(schema.idea.lng)))
    .orderBy(asc(schema.planEntry.date), asc(schema.planEntry.position))
    .all();
  const days = routeDays(route);
  const titles = dayTitles(ctx.db, tripId);
  const pictures = dayPictures(ctx.db, tripId);
  const { byDate: outings, byLeg: stopovers } = outingsOf(ctx.db, route);
  return {
    trip: {
      name: trip.name,
      startDate: trip.startDate,
      endDate: trip.endDate,
      homeName: trip.homeName,
      homeTimeZone: trip.homeTimeZone,
      picture: shownPicture(trip.picture, stopPictures(route.stops, route.destinations)),
    },
    destinations: route.destinations.map((d) => ({
      id: d.id,
      name: d.name,
      localName: local.destination(d),
      lang: d.lang,
      countryCode: d.countryCode,
      lat: d.lat,
      lng: d.lng,
      timeZone: d.timeZone,
      picture: d.picture,
    })),
    stops: route.stops.map((s, i) => ({
      id: s.id,
      number: i + 1,
      destinationId: s.destinationId,
      arriveDate: s.arriveDate,
      departDate: s.departDate,
      nights: nightsOf(s).length,
      stays: live.filter((st) => st.stopId === s.id).map(publicStay),
    })),
    legs: route.legs.map((leg) => {
      const view = legView(route, leg, stopovers, (o) => o.bookingStatus !== "cancelled");
      const shown = view.chosen;
      return {
        id: leg.id,
        fromStopId: leg.fromStopId,
        toStopId: leg.toStopId,
        stopovers: view.stopovers.map(({ key, name, lat, lng, date, visits }) => ({
          key,
          name,
          lat,
          lng,
          date,
          visits: visits.length,
        })),
        rides: view.rides.map(({ from, to, title, segmentIds, modes, modesTentative, bookingStatus }) => ({
          from,
          to,
          title,
          segmentIds,
          modes,
          modesTentative,
          bookingStatus,
        })),
        modes: view.modes,
        modesTentative: view.modesTentative,
        selected: shown
          ? {
              title: shown.title,
              mode: shown.mode,
              bookingStatus: shown.bookingStatus,
              segments: shown.segments.map(publicSegment),
            }
          : null,
      };
    }),
    days: days.map(({ date, dayNumber, stopIds, isTravelDay, isHome }) => ({
      date,
      dayNumber,
      title: titles.get(date) ?? null,
      picture: pictures.get(date) ?? null,
      stopIds,
      isTravelDay,
      isHome,
      /** "Day trip · Nara", "Stopover · Fukuoka". */
      outings: (outings.get(date) ?? []).map(outingText),
    })),
    /** Every scheduled Visit with a location, for the map. */
    visits: visits.map(({ localNameHidden, destinationId, ...v }) => ({
      ...v,
      localName: local.idea({ ...v, localNameHidden, destinationId }),
    })),
  };
}

/** One Day Plan of a shared Trip, with the same times and Hops the planner sees. */
export function sharedDayPlan(ctx: Pick<Ctx, "db">, tripId: string, date: string) {
  const plan = getDayPlan(ctx, tripId, date);
  const local = shownNames(loadRoute(ctx.db, tripId));
  return {
    date: plan.date,
    dayNumber: plan.dayNumber,
    title: plan.settings.title,
    stopIds: plan.stopIds,
    isTravelDay: plan.isTravelDay,
    isHome: plan.isHome,
    start: plan.start,
    totals: plan.totals,
    items: plan.items.map((item) => {
      const timing = {
        key: item.key,
        kind: item.kind,
        arrive: item.arrive,
        leave: item.leave,
        anchor: item.anchor,
        hop: item.hop,
      };
      switch (item.kind) {
        case "stay":
        case "checkOut":
        case "checkIn":
          return { ...timing, stay: publicStay(item.stay) };
        case "segment":
        case "arrival":
          return { ...timing, segment: publicSegment(item.segment) };
        case "ride": {
          const { fromName, toName, toLat, toLng, modes, minutes } = item.ride;
          return { ...timing, ride: { fromName, toName, toLat, toLng, modes, minutes } };
        }
        case "visit":
        case "note": {
          const { entry } = item;
          return {
            ...timing,
            entry: {
              id: entry.id,
              kind: entry.kind,
              status: entry.status,
              anchorTime: entry.anchorTime,
              durationMin: entry.durationMin,
              note: entry.kind === "note" ? entry.note : null,
              idea: entry.idea
                ? {
                    id: entry.idea.id,
                    name: entry.idea.name,
                    localName: local.idea(entry.idea),
                    category: entry.idea.category,
                    lat: entry.idea.lat,
                    lng: entry.idea.lng,
                    durationMin: entry.idea.durationMin,
                    picture: entry.idea.picture,
                  }
                : null,
            },
          };
        }
      }
    }),
  };
}
