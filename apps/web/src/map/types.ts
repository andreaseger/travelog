/**
 * Our own map interface (ADR 0002): layouts and screens use these types and `MapView`, never a
 * map library directly, so the renderer can be swapped (Google, the open map, or a China map later).
 */

/** WGS-84 coordinates, as stored. A provider with an offset system converts at its own edge. */
export type LatLng = { lat: number; lng: number };

export type MarkerKind =
  /** Station dot: the Stay, where the day starts and ends; on the route map, a Stop. */
  | "stay"
  /** A Stopover on a Leg: a small square with its name, weaker than a Stop. */
  | "stopover"
  /** A Visit: tile in its Stop's colour with its order number. */
  | "visit"
  /** The next Visit or Segment: the only yellow marker on the map. */
  | "nextUp"
  /** A Visit marked done: grey, with a tick. */
  | "done"
  /** An unscheduled Idea: dashed and quiet. */
  | "idea"
  /** An Idea in the background, such as on the Route: a small dot. */
  | "ideaDot"
  /** Several Ideas too close to tell apart: a quiet square with a count. */
  | "cluster"
  /** The phone's own position. */
  | "you"
  /** A place about to be added, not saved yet: a dashed station ring with its label. */
  | "preview";

export type MapMarker = {
  id: string;
  kind: MarkerKind;
  position: LatLng;
  /** Screen-reader name, and the label shown beside the marker when it is selected. */
  label: string;
  /** The Stop it belongs to; gives the tile its line colour. */
  stop?: number;
  /** Material Symbols name for the pictogram, usually from `ideaCategoryIcons`. */
  icon?: string;
  /** The Visit's order in the Day Plan, or a cluster's count. */
  number?: number;
  /** Drawn back, such as the Visits of other days next to the day's own. */
  faded?: boolean;
};

/** The travel between two Day Plan entries, in the Stop's line colour. */
export type HopLine = {
  id: string;
  kind: "hop";
  /** walk = dots, transit = solid 6 px, car (taxi or car) = solid 4 px. */
  mode: "walk" | "transit" | "car";
  stop: number;
  path: LatLng[];
};

/** How a Leg is drawn by its Booking Status: one that needs no booking is as settled as a booked one. */
export const legLineStatus = (status: string | undefined): LegLine["status"] =>
  status === "booked" || status === "noBooking" ? "booked" : status === "planned" ? "planned" : "idea";

/** Long-distance transport between Stops, in ink: booked solid, planned dashed, idea dotted. */
export type LegLine = {
  id: string;
  /** The Leg it is a ride of, when the Leg has several lines; selecting the Leg marks them all. */
  legId?: string;
  kind: "leg";
  status: "booked" | "planned" | "idea";
  /** Flights are drawn as arcs so they never read as a road. */
  flight?: boolean;
  path: LatLng[];
  label?: string;
};

/** A distance around a place, drawn as a ring (`ringAround`): a Stop's reach while it is adjusted. */
export type RingLine = { id: string; kind: "ring"; path: LatLng[] };

export type MapLine = HopLine | LegLine | RingLine;

export type MapViewProps = {
  /** Names the map region: "Map of Day 21". */
  label: string;
  markers: readonly MapMarker[];
  lines?: readonly MapLine[];
  /** A selected marker gets a double ring and its label; a selected Leg turns sign blue. */
  selectedId?: string | null;
  /** Highlighted from the list next to the map (hovering a card highlights its pin). */
  hoveredId?: string | null;
  /** Also called for the second click of a double-click, which never zooms the map. */
  onMarkerClick?: (id: string) => void;
  onMarkerHover?: (id: string | null) => void;
  /** A click (not a drag) on the map itself, with the coordinates under it: dropping a pin. */
  onMapClick?: (position: LatLng) => void;
  /** Ids to fit the view to; all markers and lines when left out. */
  fitTo?: readonly string[];
  /** Change it to fit the view again, e.g. when the day changes. */
  fitKey?: string | number;
  /**
   * Where to look while nothing on the map has a position, shown at city zoom: the Destination,
   * or the Trip's first one; "world" for a Trip that has no place yet. Without it such a map stays
   * empty.
   */
  fallback?: LatLng | "world" | null;
  /**
   * Draws Ideas too close to tell apart as one square with their count, for maps with hundreds of
   * them; clicking it zooms in on them.
   */
  groupIdeas?: boolean;
  /** The middle of what the map shows, and how many degrees wide that is: where a search looks. */
  onView?: (view: { center: LatLng; span: number }) => void;
  /** Extra room in px kept clear when fitting, e.g. `{ bottom: 112 }` for a sheet over the map. */
  fitPadding?: Partial<{ top: number; right: number; bottom: number; left: number }>;
  className?: string;
  /** False for a small map that only shows: no gestures, controls or pressable markers. */
  interactive?: boolean;
};
