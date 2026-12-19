import type { DayPlan, DestinationIdea } from "../../data/day.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { MapView, type HopLine, type LatLng, type MapMarker, type MapViewProps } from "../../map/index.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import type { DayContext } from "./context.ts";
import { isEntry } from "./plan.ts";

const lineModes = { walk: "walk", transit: "transit", taxi: "car", car: "car" } as const;

type Located = { lat: number | null; lng: number | null };

const located = (p: Located | null | undefined): LatLng | null =>
  p && p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null;

/**
 * What the map needs from a Day Plan entry. Both the planner's Day Plan and a Share link's
 * stripped-down one fit it.
 */
export type MapPlanItem = {
  key: string;
  kind: string;
  hop: { mode: keyof typeof lineModes } | null;
  segment?: { fromLat: number | null; fromLng: number | null; toLat: number | null; toLng: number | null };
  entry?: { status: string; idea: (Located & { name: string; category: string }) | null };
  stay?: Located & { id: string; name: string };
};

/**
 * Markers and Hop lines of a Day Plan's items: Visits numbered in order, each Stay once. `stopAt`
 * gives the Stop number of the item at an index (a Travel Day changes Stop halfway).
 */
export function planMapData(
  items: readonly MapPlanItem[],
  stopAt: (index: number) => number | undefined,
  nextUpKey?: string | null,
) {
  const markers: MapMarker[] = [];
  const lines: HopLine[] = [];
  const seenStays = new Set<string>();
  let last: LatLng | null = null;
  let number = 0;
  items.forEach((item, index) => {
    let arrival: LatLng | null = null;
    let departure: LatLng | null = null;
    const stop = stopAt(index);
    if (item.segment) {
      const s = item.segment;
      arrival = located({ lat: s.fromLat, lng: s.fromLng });
      departure = located({ lat: s.toLat, lng: s.toLng });
    } else if (item.entry) {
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
          stop,
          icon: ideaCategoryIcons[item.entry.idea.category as keyof typeof ideaCategoryIcons],
          number,
        });
      }
    } else if (item.stay) {
      arrival = departure = located(item.stay);
      if (arrival && !seenStays.has(item.stay.id)) {
        seenStays.add(item.stay.id);
        markers.push({ id: `stay:${item.stay.id}`, kind: "stay", position: arrival, label: item.stay.name });
      }
    }
    if (item.hop && last && arrival && stop !== undefined) {
      lines.push({
        id: `hop:${item.key}`,
        kind: "hop",
        mode: lineModes[item.hop.mode],
        stop,
        path: [last, arrival],
      });
    }
    if (departure) last = departure;
  });
  return { markers, lines };
}

/** Markers and Hop lines of a Day Plan; unscheduled Ideas faded. Visit markers use entry ids. */
export function dayMapData(
  plan: DayPlan,
  ctx: DayContext,
  nextUpKey: string | null | undefined,
  ideas: readonly DestinationIdea[] = [],
) {
  const { markers, lines } = planMapData(plan.items, () => ctx.stopNumber, nextUpKey);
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
  fitPadding,
}: {
  plan: DayPlan;
  ctx: DayContext;
  nextUpKey?: string | null;
  ideas?: readonly DestinationIdea[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Room kept clear when fitting, e.g. for the phone's sheet. */
  fitPadding?: MapViewProps["fitPadding"];
}) {
  const { markers, lines, fitTo } = dayMapData(plan, ctx, nextUpKey, ideas);
  return (
    <MapView
      label={`Map of ${ctx.dayName(plan.date)}`}
      markers={markers}
      lines={lines}
      fitTo={fitTo}
      fitKey={plan.date}
      fallback={mapFallback(ctx.overview, ctx.destination?.id)}
      fitPadding={fitPadding}
      selectedId={selectedId}
      onMarkerClick={onSelect}
    />
  );
}
