import type { DayPlan, DestinationIdea } from "../../data/day.ts";
import type { Overview } from "../../data/trip.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import type { MapMarker } from "../../map/index.ts";
import { isEntry } from "../day/plan.ts";
import { located, planMapData } from "../day/planMap.ts";

/** The marker of an Idea that isn't in the Day Plan shown; its Visits there use their entry ids. */
export const ideaMarker = (ideaId: string) => `idea:${ideaId}`;

/**
 * The map of a whole Stop, always with the same places. On a day its Visits are numbered and
 * joined by their Hops, and other days' Visits stand back; without one every Visit is filled.
 * Ideas without a day are outlines, faded when they are planned on another Stop.
 *
 * `fitTo` and `fitKey` keep the view still from day to day: it shows the Destination, and moves
 * only for a day that leaves it (a Day Trip, a Travel Day).
 */
export function stopMapData({
  id,
  destinationId,
  stopNumber,
  days,
  stays,
  ideas,
  plan,
  nextUpKey,
}: {
  /** The Stop's or Destination's, to fit the map again for another one. */
  id: string;
  destinationId: string;
  stopNumber: number;
  /** The dates of the Stop. */
  days: ReadonlySet<string>;
  stays: Overview["stops"][number]["stays"];
  ideas: readonly DestinationIdea[];
  /** The day shown; undefined for all of the Stop. */
  plan?: DayPlan;
  nextUpKey?: string | null;
}) {
  const visits = plan?.items.filter(isEntry) ?? [];
  const onDay = planMapData(plan?.items ?? [], () => stopNumber, nextUpKey);
  const inPlan = new Set(visits.map((v) => v.entry.ideaId));
  const drawn = new Set(onDay.markers.map((m) => m.id));
  const markers: MapMarker[] = [];
  const own: string[] = [];
  for (const stay of stays) {
    const position = located(stay);
    if (!position) continue;
    own.push(`stay:${stay.id}`);
    if (!drawn.has(`stay:${stay.id}`))
      markers.push({ id: `stay:${stay.id}`, kind: "stay", position, label: stay.name });
  }
  for (const idea of ideas) {
    const position = located(idea);
    if (!position || inPlan.has(idea.id)) continue;
    const here = idea.visits.some((v) => days.has(v.date));
    if (idea.destinationId === destinationId) own.push(ideaMarker(idea.id));
    markers.push({
      id: ideaMarker(idea.id),
      kind: here ? "visit" : "idea",
      stop: here ? stopNumber : undefined,
      position,
      label: idea.name,
      icon: ideaCategoryIcons[idea.category],
      faded: here ? !!plan : idea.visits.length > 0,
    });
  }
  const onMap = visits.filter((v) => drawn.has(v.key));
  const away = onMap.some((v) => v.entry.idea?.destinationId !== destinationId);
  own.push(...onMap.map((v) => v.key));
  return {
    // The day's own markers last, so they lie over the others.
    markers: [...markers, ...onDay.markers],
    lines: onDay.lines,
    fitTo: away ? onMap.map((v) => v.key) : own.length ? own : undefined,
    fitKey: away ? `${id} ${plan!.date}` : id,
  };
}
