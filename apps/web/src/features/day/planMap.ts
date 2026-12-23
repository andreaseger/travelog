import { ideaCategoryIcons } from "../../design/tokens.ts";
import type { HopLine, LatLng, MapMarker } from "../../map/index.ts";

const lineModes = { walk: "walk", transit: "transit", taxi: "car", car: "car" } as const;

type Located = { lat: number | null; lng: number | null };

export const located = (p: Located | null | undefined): LatLng | null =>
  p && p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null;

export const stayMarker = (
  stay: { id: string; name: string; bookingStatus?: string },
  position: LatLng,
  past: boolean,
): MapMarker => ({
  id: `stay:${stay.id}`,
  kind: "stay",
  position,
  label: stay.name,
  unbooked: stay.bookingStatus !== undefined && stay.bookingStatus !== "booked",
  when: past ? "past" : undefined,
});

/**
 * What the map needs from a Day Plan entry. Both the planner's Day Plan and a Share link's
 * stripped-down one fit it.
 */
export type MapPlanItem = {
  key: string;
  kind: string;
  /** "10:57"; a Visit shows it after its name. */
  arrive?: string;
  hop: { mode: keyof typeof lineModes } | null;
  segment?: { fromLat: number | null; fromLng: number | null; toLat: number | null; toLng: number | null };
  ride?: { toLat: number | null; toLng: number | null };
  entry?: { status: string; idea: (Located & { name: string; category: string }) | null };
  /** A Share link doesn't say whether it is booked. */
  stay?: Located & { id: string; name: string; bookingStatus?: string };
};

/**
 * Markers and Hop lines of a Day Plan's items: Visits numbered in order, each Stay once. `stopAt`
 * gives the Stop number of the item at an index (a Travel Day changes Stop halfway). What is behind
 * you is grey: everything before what is next up or up to the last Visit that is done, or the whole
 * day when it is `past`. The Hop to what is next up is blue.
 */
export function planMapData(
  items: readonly MapPlanItem[],
  stopAt: (index: number) => number | undefined,
  { nextUpKey, past = false }: { nextUpKey?: string | null; past?: boolean } = {},
) {
  const markers: MapMarker[] = [];
  const lines: HopLine[] = [];
  const seenStays = new Set<string>();
  let last: LatLng | null = null;
  let number = 0;
  const nextUp = items.findIndex((item) => item.key === nextUpKey);
  const behind = past
    ? items.length
    : nextUp >= 0
      ? nextUp
      : items.findLastIndex((item) => item.entry && item.entry.status !== "planned") + 1;
  items.forEach((item, index) => {
    let arrival: LatLng | null = null;
    let departure: LatLng | null = null;
    const stop = stopAt(index);
    if (item.segment) {
      const s = item.segment;
      arrival = located({ lat: s.fromLat, lng: s.fromLng });
      departure = located({ lat: s.toLat, lng: s.toLng });
    } else if (item.ride) {
      departure = located({ lat: item.ride.toLat, lng: item.ride.toLng });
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
          time: item.entry.status === "planned" ? item.arrive : undefined,
          when: past ? "past" : undefined,
        });
      }
    } else if (item.stay) {
      arrival = departure = located(item.stay);
      if (arrival && !seenStays.has(item.stay.id)) {
        seenStays.add(item.stay.id);
        markers.push(stayMarker(item.stay, arrival, past));
      }
    }
    if (item.hop && last && arrival && stop !== undefined) {
      lines.push({
        id: `hop:${item.key}`,
        kind: "hop",
        mode: lineModes[item.hop.mode],
        stop,
        when: index < behind ? "past" : index === nextUp ? "now" : undefined,
        path: [last, arrival],
      });
    }
    if (departure) last = departure;
  });
  return { markers, lines };
}
