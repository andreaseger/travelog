import { legFlies } from "@travelog/domain/rules";
import { legLineStatus, type LatLng, type LegLine, type MapMarker } from "../../map/types.ts";

type Placed = { lat: number | null; lng: number | null };

/** What the map needs from a Leg; the planner's and a Share link's both fit it. */
type MapLeg = {
  id: string;
  stopovers: readonly (Placed & { key: string; name: string; date: string })[];
  rides: readonly { modes: readonly string[]; modesTentative: boolean; bookingStatus: string | null }[];
  modes: readonly string[];
  modesTentative: boolean;
  selected: { bookingStatus: string } | null;
};

const MARKER = "stopover:";
const markerId = (legId: string, key: string) => `${MARKER}${legId}:${key}`;

/**
 * Whether a Stop is behind you or where you are, for its marker. On a Travel Day you are at the Stop
 * you arrive at.
 */
export function stopWhen(
  stops: readonly { id: string; arriveDate: string; departDate: string }[],
  id: string,
  today: string,
): MapMarker["when"] {
  const here = stops.filter((s) => s.arriveDate <= today && today <= s.departDate).at(-1);
  if (here?.id === id) return "now";
  const stop = stops.find((s) => s.id === id);
  return stop && stop.departDate <= today ? "past" : undefined;
}

/** The Leg a Stopover's marker belongs to; null for any other marker. */
export const legOfMarker = (id: string) => (id.startsWith(MARKER) ? id.split(":")[1]! : null);

/**
 * A Leg on the map: one line from Stop to Stop, or through its Stopovers one line for each ride,
 * drawn the way that ride is travelled, with a small square at each Stopover.
 */
export function legOnMap(
  leg: MapLeg,
  from: LatLng,
  to: LatLng,
  /** What is behind you is grey: today, and when the Leg arrives. */
  { today, arrives }: { today: string; arrives: string },
): { lines: LegLine[]; markers: MapMarker[] } {
  const past = (date: string) => (date < today ? ("past" as const) : undefined);
  const through = leg.stopovers.flatMap(({ key, name, date, lat, lng }, i) =>
    lat === null || lng === null ? [] : [{ key, name, date, position: { lat, lng }, ride: i + 1 }],
  );
  if (through.length === 0)
    return {
      lines: [
        {
          id: leg.id,
          kind: "leg",
          status: legLineStatus(leg.selected?.bookingStatus),
          flight: legFlies(leg),
          when: past(arrives),
          path: [from, to],
        },
      ],
      markers: [],
    };
  const starts = [{ position: from, ride: 0 }, ...through];
  return {
    lines: starts.map(({ position, ride }, i) => {
      const how = leg.rides[ride];
      return {
        id: `${leg.id}:${ride}`,
        legId: leg.id,
        kind: "leg",
        status: legLineStatus(how?.bookingStatus ?? undefined),
        flight: !!how && legFlies(how),
        when: past(through[i]?.date ?? arrives),
        path: [position, starts[i + 1]?.position ?? to],
      };
    }),
    markers: through.map(({ key, name, date, position }) => ({
      id: markerId(leg.id, key),
      kind: "stopover",
      position,
      label: name,
      when: date === today ? "now" : past(date),
    })),
  };
}
