import type { Area, AreaPlace } from "@travelog/domain/rules";
import type { Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import { areaPlace, destinationOfStop, kmText, type Nearness } from "../nearness.ts";

/** Ideas of one area, and what it is to the route. */
export type AreaGroup = { area: Area; place: AreaPlace; ideas: Idea[] };

export type IdeaSections = {
  /** No Stop reaches them: on the way between two first, in route order, then the biggest. */
  open: AreaGroup[];
  /** Within a Stop's reach, by Stop and distance. */
  near: AreaGroup[];
  /** In a Stop's own city, in route order. */
  inStops: AreaGroup[];
  /** Without a location or a Destination. */
  placeless: Idea[];
};

/**
 * The Trip's Ideas by area, those that still need a decision first. A Destination without a Stop is
 * listed even with no Ideas, since its notes and To-dos live nowhere else.
 */
export function ideaSections(
  overview: Overview,
  ideas: readonly Idea[],
  areas: Nearness["areas"],
): IdeaSections {
  const groups = new Map<string, AreaGroup>();
  const placeless: Idea[] = [];
  const add = (area: Area) => {
    const group = { area, place: areaPlace(overview, area), ideas: [] };
    groups.set(area.key, group);
    return group;
  };
  for (const idea of ideas) {
    const area = areas.get(idea.id);
    if (area) (groups.get(area.key) ?? add(area)).ideas.push(idea);
    else placeless.push(idea);
  }
  const visited = new Set(overview.stops.map((s) => s.destinationId));
  for (const { id, name, lat, lng } of overview.destinations)
    if (!visited.has(id) && !groups.has(id)) add({ key: id, name, lat, lng, destinationId: id });

  const order = new Map(overview.stops.map((s, i) => [s.id, i]));
  const sections: IdeaSections = { open: [], near: [], inStops: [], placeless };
  for (const group of groups.values()) {
    const { kind } = group.place;
    (kind === "in" ? sections.inStops : kind === "near" ? sections.near : sections.open).push(group);
  }
  /** Along the route; what is on its own comes after all of it. */
  const at = ({ place }: AreaGroup) =>
    place.kind === "onTheWay"
      ? order.get(place.fromStopId)!
      : place.kind === "alone"
        ? order.size
        : order.get(place.stopId)!;
  const km = ({ place }: AreaGroup) => (place.kind === "near" ? place.km : 0);
  for (const list of [sections.open, sections.near, sections.inStops])
    list.sort(
      (a, b) =>
        at(a) - at(b) ||
        km(a) - km(b) ||
        b.ideas.length - a.ideas.length ||
        a.area.name.localeCompare(b.area.name),
    );
  return sections;
}

const nameOfStop = (overview: Overview, stopId: string) =>
  destinationOfStop(
    overview,
    overview.stops.find((s) => s.id === stopId)!,
  ).name;

/** "In Osaka", "59 km from Beijing", "On the way Datong → Pingyao"; null when there is no route yet. */
export function placeText(overview: Overview, place: AreaPlace): string | null {
  if (place.kind === "in") return `In ${nameOfStop(overview, place.stopId)}`;
  if (place.kind === "near") return `${kmText(place.km)} from ${nameOfStop(overview, place.stopId)}`;
  if (place.kind === "onTheWay")
    return `On the way ${nameOfStop(overview, place.fromStopId)} → ${nameOfStop(overview, place.toStopId)}`;
  return place.nearest && `${kmText(place.nearest.km)} from ${nameOfStop(overview, place.nearest.stopId)}`;
}

/** The Stop whose view offers the area's Ideas; null when none does. */
export const planFrom = (place: AreaPlace): string | null =>
  place.kind === "alone" ? null : place.kind === "onTheWay" ? place.fromStopId : place.stopId;

/** The 0-based position of a new Stop there: on its way, after the nearest Stop, else last. */
export function stopPosition(overview: Overview, place: AreaPlace): number {
  const after =
    place.kind === "onTheWay"
      ? place.fromStopId
      : place.kind === "alone"
        ? place.nearest?.stopId
        : place.stopId;
  const index = overview.stops.findIndex((s) => s.id === after);
  return index < 0 ? overview.stops.length : index + 1;
}
