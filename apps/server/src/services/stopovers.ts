import { schema } from "@travelog/domain/db";
import { bestPlace, CITY_KM, kmBetween, legRuns, spanOf, storedOn } from "@travelog/domain/rules";
import { asc, eq } from "drizzle-orm";
import { type Ctx, DomainError, deleteRow, insertRow, must, notFound, patchRow, type Q } from "./core.ts";
import { renumberDay } from "./days.ts";
import type { In, LegOptionCreate, StopoverCreate } from "./inputs.ts";
import { outingsOf } from "./nearness.ts";
import { loadRoute, type Route } from "./trips.ts";
import { undoable } from "./undo.ts";

// The Stopovers of a Leg and what is chosen for the rides between them (the model is explained in
// packages/domain/src/rules/rides.ts). A Stopover that follows from the Visits of the Travel Day
// is stored only when something hangs on it: it was set on the Leg, or a ride was chosen there.

type Leg = typeof schema.leg.$inferSelect;
type Option = typeof schema.legOption.$inferSelect;
type Stored = typeof schema.legStopover.$inferSelect;

function rowsOf(q: Q, legId: string) {
  const stored = q.select().from(schema.legStopover).where(eq(schema.legStopover.legId, legId)).all();
  const options = q
    .select()
    .from(schema.legOption)
    .where(eq(schema.legOption.legId, legId))
    .orderBy(asc(schema.legOption.position))
    .all();
  return { stored: storedOn(legId, stored), options };
}

/** Every Stopover of a Leg in order, stored or not. */
function stopoversOn(q: Q, route: Route, legId: string) {
  const leg = must(
    route.legs.find((l) => l.id === legId),
    "Leg",
  );
  return { leg, all: outingsOf(q, route).byLeg.get(legId) ?? [] };
}

type Place = { id?: string; name: string; lat: number | null; lng: number | null };

/** Stores a Stopover before the first stored one of those that come after it. */
function store(q: Q, ctx: Ctx, tripId: string, legId: string, place: Place, after: (string | null)[]) {
  const { stored } = rowsOf(q, legId);
  const next = stored.findIndex((s) => after.includes(s.id));
  const position = next < 0 ? stored.length : next;
  stored.forEach((s, i) => {
    const moved = i < position ? i : i + 1;
    patchRow(q, ctx, tripId, "legStopover", schema.legStopover, s, { position: moved });
  });
  const { id, name, lat, lng } = place;
  return insertRow(q, ctx, tripId, "legStopover", schema.legStopover, {
    id,
    legId,
    name,
    lat,
    lng,
    position,
  });
}

/**
 * "Go via Hiroshima": sets a Stopover on a Leg, where the detour is smallest. A place the Leg
 * already goes through stays the one Stopover it is, and is kept from now on.
 */
export function goVia(ctx: Ctx, tripId: string, legId: string, input: In<typeof StopoverCreate>) {
  return ctx.db.transaction((tx) => {
    const route = loadRoute(tx, tripId);
    const { leg, all } = stopoversOn(tx, route, legId);
    const [from, to] = [leg.fromStopId, leg.toStopId].map((id) => {
      const stop = route.stops.find((s) => s.id === id);
      return stop && route.destinations.find((d) => d.id === stop.destinationId);
    });
    if (!from || !to) throw new DomainError("invalid", "Only a Leg between two Stops can have a Stopover");
    const there = all.findIndex((s) => (kmBetween(s, input) ?? Infinity) <= CITY_KM);
    const known = all[there];
    if (known?.id)
      return must(
        route.stopovers.find((s) => s.id === known.id),
        "Stopover",
      );
    const place = known ? there + 1 : bestPlace(input, from, all, to);
    return store(
      tx,
      ctx,
      tripId,
      legId,
      input,
      all.slice(place).map((s) => s.id),
    );
  });
}

/**
 * "Go direct instead": takes a Stopover (or all of them) off a Leg, with its Visits off their day;
 * their Ideas stay on the map. The rides to and from it become one again: what was chosen for the
 * first of them counts for it, else what was chosen for the second, and any other Leg Option stays
 * to choose from. Refused while one of those rides is booked on its own, so no booking is lost.
 */
export function goDirect(ctx: Ctx, tripId: string, legId: string, key?: string) {
  return undoable(ctx, (tx, ctx) => {
    const route = loadRoute(tx, tripId);
    const { leg, all } = stopoversOn(tx, route, legId);
    const going = key ? all.filter((s) => s.key === key) : all;
    if (going.length === 0) throw notFound("Stopover");
    const visits = going.flatMap((s) => s.visits);
    if (visits.length && !ctx.principal.canDelete)
      throw new DomainError("forbidden", "Deleting is not allowed");

    for (const run of legRuns(leg, all, route.stopovers, route.options)) {
      const isEnd = [all[run.from - 1], all[run.to - 1]].some((s) => s && going.includes(s));
      if (!isEnd || run.option?.bookingStatus !== "booked") continue;
      throw new DomainError(
        "conflict",
        `${run.option.title} is booked to or from ${going.map((s) => s.name).join(" and ")}: cancel that booking or make it one for the whole Leg first`,
      );
    }

    for (const stopover of going) {
      const named = route.segments.filter(
        (s) =>
          s.stopoverDestinationId &&
          leg.optionIds.includes(s.legOptionId) &&
          (kmBetween(
            route.destinations.find((d) => d.id === s.stopoverDestinationId),
            stopover,
          ) ?? (stopover.key === `segment:${s.id}` ? 0 : Infinity)) <= CITY_KM,
      );
      for (const segment of named) {
        patchRow(tx, ctx, tripId, "segment", schema.segment, segment, { stopoverDestinationId: null });
      }
      if (stopover.id) join(tx, ctx, tripId, legId, stopover.id);
    }

    const ids = new Set(visits.map((v) => v.entryId));
    const entries = tx
      .select()
      .from(schema.planEntry)
      .where(eq(schema.planEntry.tripId, tripId))
      .all()
      .filter((e) => ids.has(e.id));
    for (const entry of entries) deleteRow(tx, ctx, tripId, "planEntry", schema.planEntry, entry);
    for (const date of new Set(entries.map((e) => e.date))) renumberDay(tx, ctx, tripId, date);
    return { stopovers: going.length, visits: entries.length };
  });
}

const legRow = (q: Q, id: string) =>
  must(q.select().from(schema.leg).where(eq(schema.leg.id, id)).get(), "Leg");

/** Nothing but a mode: a Leg Option that says no more than another one with the same mode. */
const isBare = (q: Q, o: Option) =>
  !o.titleCustom &&
  o.notes === "" &&
  o.price === null &&
  !q.select().from(schema.segment).where(eq(schema.segment.legOptionId, o.id)).get();

/** Deletes a stored Stopover, making one ride of the two it was between. */
function join(q: Q, ctx: Ctx, tripId: string, legId: string, id: string) {
  const leg = legRow(q, legId);
  const { stored, options } = rowsOf(q, legId);
  const place = stored.findIndex((s) => s.id === id) + 1;
  const row = stored[place - 1]!;
  const before = stored[place - 2]?.id ?? null;
  const after = stored[place]?.id ?? null;
  const runs = legRuns(leg, stored, stored, options);
  const arriving = runs.find((r) => r.to === place);
  const leaving = runs.find((r) => r.from === place)?.option ?? null;
  if (leaving && arriving && !arriving.option)
    setChoice(q, ctx, tripId, leg, stored, arriving.from, leaving.id);
  const kept = arriving?.option ?? leaving;

  const joined = options.filter((o) => o.fromStopoverId === id || o.toStopoverId === id);
  for (const option of joined) {
    const isDouble =
      option.id !== kept?.id &&
      option.bookingStatus !== "booked" &&
      kept?.mode === option.mode &&
      isBare(q, option);
    if (isDouble) deleteRow(q, ctx, tripId, "legOption", schema.legOption, option);
    else
      patchRow(q, ctx, tripId, "legOption", schema.legOption, option, {
        ...(option.fromStopoverId === id && { fromStopoverId: before }),
        ...(option.toStopoverId === id && { toStopoverId: after }),
      });
  }
  deleteRow(q, ctx, tripId, "legStopover", schema.legStopover, row);
}

/** Notes what is chosen for the ride leaving a place of the Leg (0 is its first Stop). */
function setChoice(
  q: Q,
  ctx: Ctx,
  tripId: string,
  leg: Leg,
  stored: readonly Stored[],
  place: number,
  selectedOptionId: string | null,
) {
  if (place === 0) patchRow(q, ctx, tripId, "leg", schema.leg, legRow(q, leg.id), { selectedOptionId });
  else {
    const id = stored[place - 1]!.id;
    const row = q.select().from(schema.legStopover).where(eq(schema.legStopover.id, id)).get()!;
    patchRow(q, ctx, tripId, "legStopover", schema.legStopover, row, { selectedOptionId });
  }
}

/** Whether nothing is chosen yet for any ride a Leg Option is for. */
export function isFree(q: Q, leg: Leg, option: Option) {
  const { stored, options } = rowsOf(q, leg.id);
  const span = spanOf(option, stored);
  return legRuns(leg, stored, stored, options).every(
    (r) => !r.option || r.to <= span.from || r.from >= span.to,
  );
}

/**
 * Chooses a Leg Option for the rides it is for. One that was chosen for more than those goes on
 * counting for the rides before them, else for those after them, booked or not: "the train to
 * Kyoto" becomes the train to Hiroshima once the bus is chosen from there.
 */
export function choose(q: Q, ctx: Ctx, tripId: string, leg: Leg, option: Option) {
  const { stored, options } = rowsOf(q, leg.id);
  const span = spanOf(option, stored);
  const idAt = (place: number) => stored[place - 1]?.id ?? null;
  const set = (place: number, id: string | null) => setChoice(q, ctx, tripId, leg, stored, place, id);
  let rest: { place: number; id: string } | null = null;
  for (const { from, to, option: chosen } of legRuns(leg, stored, stored, options)) {
    if (!chosen || chosen.id === option.id || to <= span.from || from >= span.to) continue;
    if (from < span.from) {
      patchRow(q, ctx, tripId, "legOption", schema.legOption, chosen, { toStopoverId: idAt(span.from) });
      continue;
    }
    set(from, null);
    if (to <= span.to) continue;
    patchRow(q, ctx, tripId, "legOption", schema.legOption, chosen, { fromStopoverId: idAt(span.to) });
    rest = { place: span.to, id: chosen.id };
  }
  for (let place = span.from + 1; place < span.to; place++) set(place, null);
  set(span.from, option.id);
  if (rest) set(rest.place, rest.id);
}

/** Leaves the rides a Leg Option was chosen for without a choice; false when it wasn't chosen. */
export function clearChoice(q: Q, ctx: Ctx, tripId: string, leg: Leg, optionId: string): boolean {
  const { stored } = rowsOf(q, leg.id);
  let found = false;
  [leg, ...stored].forEach((row, place) => {
    if (row.selectedOptionId !== optionId) return;
    found = true;
    setChoice(q, ctx, tripId, leg, stored, place, null);
  });
  return found;
}

/** The stored Stopovers a ride starts and ends at, storing those that only followed from Visits. */
export function rideSpan(
  q: Q,
  ctx: Ctx,
  tripId: string,
  legId: string,
  ride: NonNullable<In<typeof LegOptionCreate>["ride"]>,
): { fromStopoverId: string | null; toStopoverId: string | null } {
  const { all } = stopoversOn(q, loadRoute(q, tripId), legId);
  const placeOf = (key: string) => {
    const index = all.findIndex((s) => s.key === key);
    if (index < 0) throw notFound("Stopover");
    return index;
  };
  if (ride.from !== null && ride.to !== null && placeOf(ride.from) >= placeOf(ride.to))
    throw new DomainError("invalid", "A ride must end at a later Stopover than it starts at");
  const idOf = (key: string | null) => {
    if (key === null) return null;
    const index = placeOf(key);
    const { id, name, lat, lng } = all[index]!;
    if (id) return id;
    const row = store(
      q,
      ctx,
      tripId,
      legId,
      { name, lat, lng },
      all.slice(index + 1).map((s) => s.id),
    );
    all[index] = { ...all[index]!, id: row.id };
    return row.id;
  };
  return { fromStopoverId: idOf(ride.from), toStopoverId: idOf(ride.to) };
}

/**
 * After a new order of a Travel Day: the Stopovers set on its Leg follow the order of their
 * Visits, unless a ride between them was chosen, which says which way they are travelled.
 */
export function alignStopovers(q: Q, ctx: Ctx, tripId: string, date: string) {
  const route = loadRoute(q, tripId);
  for (const [legId, all] of outingsOf(q, route).byLeg) {
    const stored = storedOn(legId, route.stopovers);
    const isTied = route.options.some((o) => o.legId === legId && (o.fromStopoverId || o.toStopoverId));
    if (stored.length < 2 || isTied) continue;
    const planned = all.filter((s) => s.id && s.visits.some((v) => v.date === date));
    const inOrder = [...planned].sort((a, b) => a.visits[0]!.position - b.visits[0]!.position);
    const order = all.filter((s) => s.id).map((s) => (planned.includes(s) ? inOrder.shift()! : s));
    order.forEach((s, position) => {
      const row = stored.find((r) => r.id === s.id)!;
      patchRow(q, ctx, tripId, "legStopover", schema.legStopover, row, { position });
    });
  }
}
