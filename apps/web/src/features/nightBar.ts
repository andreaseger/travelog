import type { Overview } from "../data/trip.ts";
import type { BarStop } from "../layouts/NightBar.tsx";
import { stopNights } from "../layouts/nights.ts";
import { shortDate } from "./day/plan.ts";
import { destinationLocalName } from "./localName.ts";
import { stopLink } from "./stop/links.ts";
import { destinationOf, stopOn } from "./TripFrame.tsx";

/** How many Conflicts are about this Stop: its place in the route, a Stay or one of its days. */
function conflictsOf(overview: Overview, stop: Overview["stops"][number]) {
  return overview.todos.filter(({ kind, link }) => {
    if (kind !== "conflict") return false;
    if (link.type === "stop") return link.id === stop.id;
    if (link.type === "stay") return stop.stays.some((s) => s.id === link.id);
    return link.type === "day" && stopOn(overview, link.id)?.id === stop.id;
  }).length;
}

/** The Trip's Stops as the night bar draws them. */
export function nightBarStops(tripId: string, overview: Overview, today: string): BarStop[] {
  const titles = new Map(overview.days.map((d) => [d.date, d.title]));
  return overview.stops.map((stop) => {
    const destination = destinationOf(overview, stop.destinationId);
    return {
      id: stop.id,
      number: stop.number,
      name: destination?.name ?? "",
      local: destination && destinationLocalName(overview, destination),
      from: shortDate(stop.arriveDate).replace(/^\w+ /, ""),
      nights: stopNights(stop, today).map((night) => ({
        ...night,
        day: shortDate(night.date),
        title: titles.get(night.date) ?? null,
        link: stopLink(tripId, overview, stop.id, night.date),
      })),
      conflicts: conflictsOf(overview, stop),
      link: stopLink(tripId, overview, stop.id),
    };
  });
}
