import type { DayPlan, DestinationIdea } from "../../data/day.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { MapView, type HopLine, type LatLng, type MapMarker } from "../../map/index.ts";
import type { DayContext } from "./context.ts";
import { isEntry } from "./plan.ts";

const lineModes = { walk: "walk", transit: "transit", taxi: "car", car: "car" } as const;

const located = (p: { lat: number | null; lng: number | null } | null | undefined): LatLng | null =>
  p && p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null;

/** Markers and Hop lines of a Day Plan; unscheduled Ideas faded. Visit markers use entry ids. */
export function dayMapData(
  plan: DayPlan,
  ctx: DayContext,
  nextUpKey: string | null | undefined,
  ideas: readonly DestinationIdea[] = [],
) {
  const markers: MapMarker[] = [];
  const lines: HopLine[] = [];
  const seenStays = new Set<string>();
  let last: LatLng | null = null;
  let number = 0;
  for (const item of plan.items) {
    let arrival: LatLng | null = null;
    let departure: LatLng | null = null;
    if (item.kind === "segment") {
      const s = item.segment;
      arrival = located({ lat: s.fromLat, lng: s.fromLng });
      departure = located({ lat: s.toLat, lng: s.toLng });
    } else if (isEntry(item)) {
      const idea = item.entry.status === "skipped" ? null : item.entry.idea;
      arrival = departure = located(idea);
      const at = located(item.entry.idea);
      if (item.kind === "visit" && item.entry.idea && at) {
        number++;
        markers.push({
          id: item.key,
          kind: item.entry.status !== "planned" ? "done" : item.key === nextUpKey ? "nextUp" : "visit",
          position: at,
          label: item.entry.idea.name,
          stop: ctx.stopNumber,
          icon: ideaCategoryIcons[item.entry.idea.category as keyof typeof ideaCategoryIcons],
          number,
        });
      }
    } else {
      arrival = departure = located(item.stay);
      if (arrival && !seenStays.has(item.stay.id)) {
        seenStays.add(item.stay.id);
        markers.push({ id: `stay:${item.stay.id}`, kind: "stay", position: arrival, label: item.stay.name });
      }
    }
    if (item.hop && last && arrival) {
      lines.push({
        id: `hop:${item.key}`,
        kind: "hop",
        mode: lineModes[item.hop.mode],
        stop: ctx.stopNumber,
        path: [last, arrival],
      });
    }
    if (departure) last = departure;
  }
  const scheduled = new Set(
    plan.items.flatMap((i) => (isEntry(i) && i.entry.ideaId ? [i.entry.ideaId] : [])),
  );
  for (const idea of ideas) {
    const at = located(idea);
    if (!at || scheduled.has(idea.id) || idea.visits.length > 0) continue;
    markers.push({
      id: `idea:${idea.id}`,
      kind: "idea",
      position: at,
      label: idea.name,
      icon: ideaCategoryIcons[idea.category as keyof typeof ideaCategoryIcons],
    });
  }
  const fitTo = markers.filter((m) => m.kind !== "idea").map((m) => m.id);
  return { markers, lines, fitTo: fitTo.length > 0 ? fitTo : undefined };
}

export function DayMap({
  plan,
  ctx,
  nextUpKey,
  ideas,
  selectedId,
  onSelect,
}: {
  plan: DayPlan;
  ctx: DayContext;
  nextUpKey?: string | null;
  ideas?: readonly DestinationIdea[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  const { markers, lines, fitTo } = dayMapData(plan, ctx, nextUpKey, ideas);
  return (
    <MapView
      label={`Map of ${ctx.dayName(plan.date)}`}
      markers={markers}
      lines={lines}
      fitTo={fitTo}
      fitKey={plan.date}
      selectedId={selectedId}
      onMarkerClick={onSelect}
    />
  );
}
