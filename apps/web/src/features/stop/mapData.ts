import { CITY_KM, isInCity, kmBetween, positionOf } from "@travelog/domain/rules";
import type { Idea } from "../../data/board.ts";
import type { DayPlan } from "../../data/day.ts";
import type { Overview } from "../../data/trip.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import type { MapLine, MapMarker } from "../../map/index.ts";
import { ringAround } from "../../map/projection.ts";
import { isEntry } from "../day/plan.ts";
import { located, planMapData, stayMarker } from "../day/planMap.ts";

const RING_ID = "reach";

/** The marker of an Idea that isn't in the Day Plan shown; its Visits there use their entry ids. */
export const ideaMarker = (ideaId: string) => `idea:${ideaId}`;

/**
 * The map of a whole Stop, always with the same places. On a day its Visits are numbered and
 * joined by their Hops, and other days' Visits stand back; without one every Visit is filled, grey
 * with a tick once it is done.
 * Ideas without a day are outlines, faded when they are planned on another Stop.
 *
 * `fitTo` and `fitKey` keep the view still from day to day: it shows the city, not all that is near
 * it, and moves only for a day that leaves it (a Day Trip, a Travel Day) and for the ring of the
 * reach while that is adjusted.
 */
export function stopMapData({
  id,
  destination,
  stopNumber,
  days,
  stays,
  ideas,
  plan,
  nextUpKey,
  today,
  reachKm = null,
}: {
  /** The Stop's, to fit the map again for another one. */
  id: string;
  destination: Overview["destinations"][number];
  stopNumber: number;
  /** The dates of the Stop. */
  days: ReadonlySet<string>;
  stays: Overview["stops"][number]["stays"];
  ideas: readonly Idea[];
  /** The day shown; undefined for all of the Stop. */
  plan?: DayPlan;
  nextUpKey?: string | null;
  /** The days before it are behind you. */
  today: string;
  /** Draws a ring this far around the Destination. */
  reachKm?: number | null;
}) {
  const middle = positionOf(destination);
  // One kept with the city from far away doesn't widen the view.
  const inCity = (idea: Pick<Idea, "destinationId" | "lat" | "lng">) =>
    middle ? (kmBetween(idea, middle) ?? Infinity) <= CITY_KM : isInCity(idea, destination);
  const visits = plan?.items.filter(isEntry) ?? [];
  const onDay = planMapData(plan?.items ?? [], () => stopNumber, {
    nextUpKey,
    past: !!plan && plan.date < today,
  });
  const inPlan = new Set(visits.map((v) => v.entry.ideaId));
  const drawn = new Set(onDay.markers.map((m) => m.id));
  const markers: MapMarker[] = [];
  const own: string[] = [];
  for (const stay of stays) {
    const position = located(stay);
    if (!position || stay.bookingStatus === "cancelled") continue;
    own.push(`stay:${stay.id}`);
    if (!drawn.has(`stay:${stay.id}`)) markers.push(stayMarker(stay, position, stay.checkOutDate <= today));
  }
  for (const idea of ideas) {
    const position = located(idea);
    if (!position || inPlan.has(idea.id)) continue;
    const here = idea.visits.filter((v) => days.has(v.date));
    const done = here.some((v) => v.status === "done") && !here.some((v) => v.status === "planned");
    const past = here.length > 0 && here.every((v) => v.date < today);
    if (inCity(idea)) own.push(ideaMarker(idea.id));
    markers.push({
      id: ideaMarker(idea.id),
      // On a day, what another day holds stands back whether it is done or not.
      kind: !here.length ? "idea" : done && !plan ? "done" : "visit",
      stop: here.length ? stopNumber : undefined,
      position,
      label: idea.name,
      icon: ideaCategoryIcons[idea.category],
      when: past || (idea.visited && !idea.visits.length) ? "past" : undefined,
      faded: here.length ? !!plan : idea.visits.length > 0,
    });
  }
  const onMap = visits.filter((v) => drawn.has(v.key));
  const away = onMap.some((v) => v.entry.idea && !inCity(v.entry.idea));
  own.push(...onMap.map((v) => v.key));
  const ring: MapLine[] =
    middle && reachKm !== null ? [{ id: RING_ID, kind: "ring", path: ringAround(middle, reachKm) }] : [];
  if (ring.length)
    return {
      markers: [...markers, ...onDay.markers],
      lines: [...onDay.lines, ...ring],
      fitTo: [RING_ID],
      fitKey: `${id} ${reachKm} km`,
    };
  return {
    // The day's own markers last, so they lie over the others.
    markers: [...markers, ...onDay.markers],
    lines: onDay.lines,
    fitTo: away ? onMap.map((v) => v.key) : own.length ? own : undefined,
    fitKey: away ? `${id} ${plan!.date}` : id,
  };
}
