import { schema } from "@travelog/domain/db";
import type { DocumentCandidate } from "@travelog/domain/rules";
import type { DocumentOwner } from "@travelog/domain/schema";
import { and, asc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import type { Q } from "./core.ts";
import { tripIdeas } from "./nearness.ts";
import { loadRoute } from "./trips.ts";

// What a document can belong to: a Stay, a Leg Option, an Idea or the whole Trip.

export type OwnerRef = { ownerType: DocumentOwner; ownerId: string };

/** An owner as the matching rule needs it, and in words. */
export type Owner = DocumentCandidate & {
  name: string;
  /** Where it is: the Destination, or both ends of a Leg. */
  where: string | null;
  /** Its first day. */
  date: string | null;
};

/** Holds for rows of `document` or `document_upload` whose owner is there and in the row's own Trip. */
export function ownerIsThere(t: typeof schema.document | typeof schema.documentUpload): SQL {
  const { stay, stop, legOption, leg, tripIdea } = schema;
  return or(
    and(eq(t.ownerType, "trip"), eq(t.ownerId, t.tripId)),
    and(
      eq(t.ownerType, "stay"),
      sql`exists (select 1 from ${stay} inner join ${stop} on ${stop.id} = ${stay.stopId} where ${stay.id} = ${t.ownerId} and ${stop.tripId} = ${t.tripId})`,
    ),
    and(
      eq(t.ownerType, "legOption"),
      sql`exists (select 1 from ${legOption} inner join ${leg} on ${leg.id} = ${legOption.legId} where ${legOption.id} = ${t.ownerId} and ${leg.tripId} = ${t.tripId})`,
    ),
    and(
      eq(t.ownerType, "idea"),
      sql`exists (select 1 from ${tripIdea} where ${tripIdea.id} = ${t.ownerId} and ${tripIdea.tripId} = ${t.tripId})`,
    ),
  )!;
}

/** Everything on a Trip that a document can belong to, in the order of the route, Ideas last; `everywhere` those not near it too. */
export function ownersOf(q: Q, tripId: string, { everywhere = false } = {}): Owner[] {
  const { stay, stop, destination, leg, legOption, legStopover, segment, planEntry } = schema;
  const stops = q
    .select()
    .from(stop)
    .innerJoin(destination, eq(destination.id, stop.destinationId))
    .where(eq(stop.tripId, tripId))
    .orderBy(asc(stop.position))
    .all();
  const stopOf = new Map(stops.map((s) => [s.stop.id, s]));
  const stopIds = [...stopOf.keys()];
  const stays = q
    .select()
    .from(stay)
    .where(inArray(stay.stopId, stopIds))
    .orderBy(asc(stay.checkInDate))
    .all()
    .map((row): Owner => {
      const city = stopOf.get(row.stopId)!.destination;
      return {
        ownerType: "stay",
        ownerId: row.id,
        name: row.name,
        where: city.name,
        date: row.checkInDate,
        bookingRefs: [row.bookingRef],
        names: [row.name],
        cities: [city.name, city.localName],
        dates: [row.checkInDate, row.checkOutDate],
      };
    });

  const legs = q.select().from(leg).where(eq(leg.tripId, tripId)).all();
  const legIds = legs.map((l) => l.id);
  const options = q
    .select()
    .from(legOption)
    .where(inArray(legOption.legId, legIds))
    .orderBy(asc(legOption.position))
    .all();
  const segments = q
    .select()
    .from(segment)
    .where(
      inArray(
        segment.legOptionId,
        options.map((o) => o.id),
      ),
    )
    .orderBy(asc(segment.position))
    .all();
  const chosen = new Set(
    [
      ...legs,
      ...q
        .select({ selectedOptionId: legStopover.selectedOptionId })
        .from(legStopover)
        .where(inArray(legStopover.legId, legIds))
        .all(),
    ].map((l) => l.selectedOptionId),
  );
  const legOptions = options.map((row): Owner => {
    const itsLeg = legs.find((l) => l.id === row.legId)!;
    const from = itsLeg.fromStopId ? stopOf.get(itsLeg.fromStopId) : undefined;
    const to = itsLeg.toStopId ? stopOf.get(itsLeg.toStopId) : undefined;
    const rides = segments.filter((s) => s.legOptionId === row.id);
    const date = rides[0]?.departDate ?? from?.stop.departDate ?? to?.stop.arriveDate ?? null;
    return {
      ownerType: "legOption",
      ownerId: row.id,
      name: row.title,
      where: `${from?.destination.name ?? "Home"} → ${to?.destination.name ?? "Home"}`,
      date,
      bookingRefs: rides.map((s) => s.bookingRef),
      names: [
        ...rides.map((s) => (s.number ? [s.carrier, s.number].filter(Boolean).join(" ") : null)),
        ...rides.map((s) => (s.mode === "flight" ? s.number : null)),
        row.titleCustom ? row.title : null,
      ],
      cities: [
        ...[from, to].flatMap((s) => (s ? [s.destination.name, s.destination.localName] : [])),
        ...rides.flatMap((s) => [s.fromName, s.toName]),
      ],
      dates: rides.length ? rides.map((s) => s.departDate) : date ? [date] : [],
      preferred: chosen.has(row.id),
    };
  });

  const visits = q
    .select({ ideaId: planEntry.ideaId, date: planEntry.date })
    .from(planEntry)
    .where(eq(planEntry.tripId, tripId))
    .orderBy(asc(planEntry.date))
    .all();
  const ideas = tripIdeas(q, loadRoute(q, tripId), { everywhere }).map((row): Owner => {
    const dates = visits.filter((v) => v.ideaId === row.id).map((v) => v.date);
    return {
      ownerType: "idea",
      ownerId: row.id,
      name: row.name,
      where: null,
      date: dates[0] ?? null,
      bookingRefs: [],
      names: [row.name, row.localName],
      cities: [],
      dates,
    };
  });
  return [...stays, ...legOptions, ...ideas];
}

/** Active links whose owner is there. */
export const activeLink = () => and(isNull(schema.document.removedAt), ownerIsThere(schema.document));
