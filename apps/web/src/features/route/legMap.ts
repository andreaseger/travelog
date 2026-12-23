import { legFlies } from "@travelog/domain/rules";
import { legLineStatus, type LatLng, type LegLine, type MapMarker } from "../../map/types.ts";

type Placed = { lat: number | null; lng: number | null };

/** What the map needs from a Leg; the planner's and a Share link's both fit it. */
type MapLeg = {
  id: string;
  stopovers: readonly (Placed & { key: string; name: string })[];
  rides: readonly { modes: readonly string[]; modesTentative: boolean; bookingStatus: string | null }[];
  modes: readonly string[];
  modesTentative: boolean;
  selected: { bookingStatus: string } | null;
};

const MARKER = "stopover:";
const markerId = (legId: string, key: string) => `${MARKER}${legId}:${key}`;

/** The Leg a Stopover's marker belongs to; null for any other marker. */
export const legOfMarker = (id: string) => (id.startsWith(MARKER) ? id.split(":")[1]! : null);

/**
 * A Leg on the map: one line from Stop to Stop, or through its Stopovers one line for each ride,
 * drawn the way that ride is travelled, with a small square at each Stopover.
 */
export function legOnMap(leg: MapLeg, from: LatLng, to: LatLng): { lines: LegLine[]; markers: MapMarker[] } {
  const through = leg.stopovers.flatMap(({ key, name, lat, lng }, i) =>
    lat === null || lng === null ? [] : [{ key, name, position: { lat, lng }, ride: i + 1 }],
  );
  if (through.length === 0)
    return {
      lines: [
        {
          id: leg.id,
          kind: "leg",
          status: legLineStatus(leg.selected?.bookingStatus),
          flight: legFlies(leg),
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
        path: [position, starts[i + 1]?.position ?? to],
      };
    }),
    markers: through.map(({ key, name, position }) => ({
      id: markerId(leg.id, key),
      kind: "stopover",
      position,
      label: name,
    })),
  };
}
