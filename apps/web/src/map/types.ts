/**
 * Our own map interface (ADR 0002): layouts and screens use these types and `MapView`, never a
 * map library directly, so the renderer can be swapped (Google, the open map, or a China map later).
 */

/** WGS-84 coordinates, as stored. A provider with an offset system converts at its own edge. */
export type LatLng = { lat: number; lng: number };

/** A part of the map: its middle, how many degrees wide it is, and its edges (the middle isn't halfway between them). */
export type MapArea = { center: LatLng; span: number; south: number; north: number };

/** Whether a place is on that part of the map. */
export const isOn = ({ center, span, south, north }: MapArea, { lat, lng }: LatLng) => {
  const east = Math.abs(((lng - center.lng + 540) % 360) - 180);
  return lat >= south && lat <= north && east <= span / 2;
};

export type MarkerKind =
  /** A Stop on the route: a tile with its number. */
  | "stop"
  /** The Stay, where the day starts and ends: round and larger, with a bed. */
  | "stay"
  /** A Stopover on a Leg: a small square on the line, without a number. */
  | "stopover"
  /** A Visit: a tile with its order number that day, or with its category. */
  | "visit"
  /** The next Visit or Segment: blue and larger. */
  | "nextUp"
  /** A Visit marked done: grey, with a tick. */
  | "done"
  /** An Idea without a day: a dashed outline. */
  | "idea"
  /** An Idea in the background, such as on the Route: a small dot. */
  | "ideaDot"
  /** Several Ideas too close to tell apart: round, with the count; dashed when none has a day. */
  | "cluster"
  /** The phone's own position. */
  | "you"
  /** A place about to be added, not saved yet: a dashed outline with its name. */
  | "preview";

export type MapMarker = {
  id: string;
  kind: MarkerKind;
  position: LatLng;
  /** The name: read out, and shown beside the marker where there is room. */
  label: string;
  /** Its name in local script, after the label. */
  local?: { text: string; lang: string };
  /** The Stop it is; its colour if Stops are coloured. */
  stop?: number;
  /** How many nights a Stop has: the longer one goes first where two are in each other's way. */
  nights?: number;
  /** When a Visit starts, "10:57": after its name. */
  time?: string;
  /** A Stay that isn't booked yet: an outline. One that nothing is said about is filled, as on a Share link. */
  unbooked?: boolean;
  /**
   * Behind you (grey), or where you are (blue): for a Stop, a Stopover, a Visit or (grey) a Stay. An
   * Idea is grey once it was visited on an earlier Trip.
   */
  when?: "past" | "now";
  /** Material Symbols name for the pictogram, usually from `ideaCategoryIcons`. */
  icon?: string;
  /** The Visit's order in the Day Plan, or a cluster's count. */
  number?: number;
  /** On another day than the one shown, or on another Stop. */
  faded?: boolean;
  /** A group of Ideas of which none has a day. */
  open?: boolean;
  /** Its name shows only when it is selected. */
  unnamed?: boolean;
};

/** The travel between two Day Plan entries. */
export type HopLine = {
  id: string;
  kind: "hop";
  /** Walking as dots, transit and car solid. */
  mode: "walk" | "transit" | "car";
  /** Its Stop, whose colour it takes if Stops are coloured. */
  stop: number;
  /** Done (grey), or the next one (blue). */
  when?: "past" | "now";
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
  /** Behind you: grey. */
  when?: "past";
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
  /** The Destination whose public transport lines it can show; without one only stations and railways do. */
  city?: { tripId: string; destinationId: string };
  /** A selected marker gets a ring and its name; a selected Leg turns thick. */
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
   * Draws Ideas too close to tell apart as one round marker with their count, for maps with hundreds of
   * them; clicking it zooms in on them.
   */
  groupIdeas?: boolean;
  /** What the map shows now: where a search looks, and what a list that follows the map lists. */
  onView?: (view: MapArea) => void;
  /** Extra room in px kept clear when fitting, e.g. `{ bottom: 112 }` for a sheet over the map. */
  fitPadding?: Partial<{ top: number; right: number; bottom: number; left: number }>;
  className?: string;
  /** False for a small map that only shows: no gestures, controls or pressable markers. */
  interactive?: boolean;
};
