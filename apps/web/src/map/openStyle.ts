import type {
  ExpressionSpecification,
  LayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import { mapColour, naturalMap, type MapLook } from "../design/tokens.ts";
import { isLineSelected, lineStyle } from "./lineStyle.ts";
import { arcLatLngs } from "./projection.ts";
import type { MapLine } from "./types.ts";

// The open map's style (ADR 0005): OpenFreeMap's OpenStreetMap tiles in grey, with few names, so
// the trip is the darkest thing on it, or in natural colours with public transport for who picks
// that (design language, Map layers). Lines are part of the style: MapLibre
// applies just the difference when they change.

const TILES = "https://tiles.openfreemap.org";

/** Names in Latin script, with the local one underneath (or after it, along a road). */
const names = (separator: string): ExpressionSpecification => [
  "case",
  ["has", "name:nonlatin"],
  [
    "concat",
    ["coalesce", ["get", "name:en"], ["get", "name:latin"], ""],
    separator,
    ["get", "name:nonlatin"],
  ],
  ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]],
];
const isClass = (...classes: string[]): ExpressionSpecification => [
  "match",
  ["get", "class"],
  classes,
  true,
  false,
];
const isStation = (...subclasses: string[]): ExpressionSpecification => [
  "all",
  isClass("railway"),
  ["match", ["get", "subclass"], subclasses, true, false],
];
/** How a name at a spot is set. */
const name = (size: number) =>
  ({
    "text-field": names("\n"),
    "text-font": ["Noto Sans Regular"],
    "text-size": size,
    "text-max-width": 8,
    "symbol-sort-key": ["get", "rank"],
  }) satisfies SymbolLayerSpecification["layout"];
/** Widths in px at zoom 8, 14 and 18. */
const width = (z8: number, z14: number, z18: number): ExpressionSpecification => [
  "interpolate",
  ["exponential", 1.4],
  ["zoom"],
  8,
  z8,
  14,
  z14,
  18,
  z18,
];

/** What the map shows besides the trip. */
export type StyleLayers = {
  transport: boolean;
  /** Where the lines are (transitGeoJson), once they are known. */
  transitUrl?: string | null;
};

const LINES = "transit-lines";

function baseLayers(
  look: MapLook,
  { transport, transitUrl }: StyleLayers,
  named: readonly string[],
): LayerSpecification[] {
  const c = mapColour(look);
  const natural = look.natural ? naturalMap[look.mode] : null;
  const source = "osm";
  /** A plain area of land, only in natural colours. */
  const area = (id: string, layer: string, colour: string, ...classes: string[]): LayerSpecification => ({
    id,
    type: "fill",
    source,
    "source-layer": layer,
    filter: isClass(...classes),
    paint: { "fill-color": colour, "fill-antialias": false },
  });
  const text = { "text-color": c.muted, "text-halo-color": c.land, "text-halo-width": 1.5 };
  const round = { "line-cap": "round", "line-join": "round" } as const;
  /** Our own markers name these. */
  const unnamed: ExpressionSpecification[] = [
    ["!", ["in", ["coalesce", ["get", "name:en"], ["get", "name"]], ["literal", [...named]]]],
  ];
  return [
    { id: "ground", type: "background", paint: { "background-color": c.land } },
    ...(natural
      ? [
          area("farmland", "landcover", natural.farmland, "farmland"),
          area("grass", "landcover", natural.grass, "grass"),
          area("cemetery", "landuse", natural.grass, "cemetery"),
          area("wood", "landcover", natural.wood, "wood"),
          area("sand", "landcover", natural.sand, "sand"),
        ]
      : []),
    {
      id: "water",
      type: "fill",
      source,
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"],
      paint: { "fill-color": c.sea },
    },
    {
      id: "waterway",
      type: "line",
      source,
      "source-layer": "waterway",
      paint: { "line-color": c.sea, "line-width": width(0.5, 2, 6) },
    },
    {
      id: "building",
      type: "fill",
      source,
      "source-layer": "building",
      minzoom: 14,
      paint: {
        "fill-color": natural?.building ?? c.road,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 16, natural ? 0.9 : 0.35],
      },
    },
    {
      id: "path",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 14,
      filter: isClass("path", "track"),
      layout: round,
      paint: {
        "line-color": natural?.casing ?? c.road,
        "line-width": width(0, 0.8, 4),
        "line-dasharray": [2, 1.5],
      },
    },
    ...(natural
      ? [
          {
            // An edge, so white roads show on light land.
            id: "major-road-casing",
            type: "line",
            source,
            "source-layer": "transportation",
            minzoom: 10,
            filter: isClass("motorway", "trunk", "primary", "secondary"),
            layout: round,
            paint: { "line-color": natural.casing, "line-width": width(1.6, 5.5, 25) },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      id: "minor-road",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 11,
      filter: isClass("minor", "service", "tertiary"),
      layout: round,
      paint: { "line-color": c.road, "line-width": width(0.2, 2, 14) },
    },
    {
      // Clearly lighter than the Hops behind you, which are grey as well; stronger with public transport.
      id: "rail",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 8,
      // "transit" is subways and trams, which are drawn in their colours then.
      filter: transitUrl ? isClass("rail") : isClass("rail", "transit"),
      paint: transport
        ? { "line-color": c.muted, "line-opacity": 0.6, "line-width": width(0.8, 1.6, 3) }
        : { "line-color": c.past, "line-opacity": natural ? 0.45 : 0.25, "line-width": width(0.6, 1, 2) },
    },
    {
      id: "major-road",
      type: "line",
      source,
      "source-layer": "transportation",
      // From afar a web of roads would be louder than the route.
      minzoom: 8,
      filter: isClass("motorway", "trunk", "primary", "secondary"),
      layout: round,
      paint: { "line-color": c.road, "line-width": width(1, 4, 22) },
    },
    {
      id: "border",
      type: "line",
      source,
      "source-layer": "boundary",
      filter: ["all", ["<=", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": c.past, "line-opacity": 0.6, "line-dasharray": [3, 2], "line-width": 1 },
    },
    ...(transitUrl
      ? [
          {
            id: "transit-casing",
            type: "line",
            source: LINES,
            layout: round,
            paint: { "line-color": natural ? c.ground : c.land, "line-width": width(2.5, 6, 10) },
          } satisfies LayerSpecification,
          {
            id: "transit-line",
            type: "line",
            source: LINES,
            layout: round,
            paint: { "line-color": ["get", "colour"], "line-width": width(1.2, 3.5, 6) },
          } satisfies LayerSpecification,
        ]
      : []),
    ...(transport
      ? [
          {
            id: "station",
            type: "circle",
            source,
            "source-layer": "poi",
            minzoom: 11.5,
            filter: isStation("station", "halt", "subway", "tram_stop"),
            paint: {
              "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 1.8, 14, 4],
              "circle-color": c.ground,
              "circle-stroke-color": c.muted,
              "circle-stroke-width": 1.3,
            },
          } satisfies LayerSpecification,
        ]
      : []),
    ...(natural
      ? [
          {
            id: "water-name",
            type: "symbol",
            source,
            "source-layer": "water_name",
            layout: name(11),
            paint: { "text-color": natural.waterName, "text-halo-color": c.sea, "text-halo-width": 1 },
          } satisfies LayerSpecification,
          {
            id: "river-name",
            type: "symbol",
            source,
            "source-layer": "waterway",
            minzoom: 11,
            layout: { ...name(11), "symbol-placement": "line", "text-field": names(" ") },
            paint: { "text-color": natural.waterName, "text-halo-color": c.land, "text-halo-width": 1 },
          } satisfies LayerSpecification,
          {
            id: "park-name",
            type: "symbol",
            source,
            "source-layer": "poi",
            minzoom: 13,
            filter: ["all", isClass("park"), ["<=", ["get", "rank"], 20], ...unnamed],
            layout: name(11),
            paint: { "text-color": natural.parkName, "text-halo-color": c.land, "text-halo-width": 1.2 },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      id: "road-name",
      type: "symbol",
      source,
      "source-layer": "transportation_name",
      minzoom: 15,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 400,
        "text-field": names(" "),
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
      },
      paint: text,
    },
    {
      id: "station-name",
      type: "symbol",
      source,
      "source-layer": "poi",
      minzoom: transport ? 12.5 : 13,
      filter: transport ? isStation("station", "halt", "subway") : isStation("station", "halt"),
      // Below its dot, when it has one.
      layout: transport ? { ...name(11), "text-anchor": "top", "text-offset": [0, 0.5] } : name(11),
      paint: text,
    },
    ...(transitUrl
      ? [
          {
            id: "transit-ref",
            type: "symbol",
            source: LINES,
            layout: {
              "symbol-placement": "line",
              "symbol-spacing": 260,
              "text-field": ["get", "ref"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 11,
              "text-rotation-alignment": "viewport",
            },
            // On a patch of the line's own colour, like its sign.
            paint: {
              "text-color": ["get", "onIt"],
              "text-halo-color": ["get", "colour"],
              "text-halo-width": 3,
            },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      id: "place-name",
      type: "symbol",
      source,
      "source-layer": "place",
      // Countries and cities from afar; smaller places only where you are close enough to walk.
      filter: [
        "all",
        ...unnamed,
        [
          "any",
          isClass("country"),
          ["all", isClass("city"), ["<=", ["get", "rank"], ["step", ["zoom"], 3, 6, 6, 8, 14]]],
          ["all", isClass("city", "town"), [">=", ["zoom"], 10]],
          ["all", isClass("village", "suburb"), [">=", ["zoom"], 12]],
          ["all", isClass("quarter", "neighbourhood"), [">=", ["zoom"], 14]],
        ],
      ],
      layout: {
        ...name(11),
        "text-size": ["match", ["get", "class"], ["country", "city"], 13, 11],
      },
      paint: text,
    },
  ];
}

/** Hops and Legs as one source and layer each, drawn by the shared `lineStyle`. */
function lineLayers(lines: readonly MapLine[], look: MapLook, selectedId: string | null | undefined) {
  const sources: StyleSpecification["sources"] = {};
  const layers: LayerSpecification[] = [];
  for (const line of lines) {
    if (line.path.length < 2) continue;
    const style = lineStyle(line, look, isLineSelected(line, selectedId));
    const path =
      line.kind === "leg" && line.flight ? arcLatLngs(line.path[0]!, line.path.at(-1)!) : line.path;
    const id = `line:${line.id}`;
    sources[id] = {
      type: "geojson",
      data: { type: "LineString", coordinates: path.map((p) => [p.lng, p.lat]) },
    };
    layers.push({
      id,
      type: "line",
      source: id,
      layout: { "line-join": "round", "line-cap": style.dash && style.dash[0] > 0 ? "butt" : "round" },
      paint: {
        "line-color": style.colour,
        "line-width": style.width,
        // MapLibre counts dashes in line widths.
        ...(style.dash && { "line-dasharray": style.dash.map((px) => px / style.width) }),
      },
    });
  }
  return { sources, layers };
}

export function openStyle(
  look: MapLook,
  lines: readonly MapLine[],
  selectedId?: string | null,
  /** Places our markers name already, so the map leaves their names out. */
  named: readonly string[] = [],
  layers: StyleLayers = { transport: false },
): StyleSpecification {
  const drawn = lineLayers(lines, look, selectedId);
  const base = baseLayers(look, layers, named);
  const firstName = base.findIndex((l) => l.type === "symbol");
  return {
    version: 8,
    glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      osm: { type: "vector", url: `${TILES}/planet` },
      ...(layers.transitUrl && { [LINES]: { type: "geojson", data: layers.transitUrl } }),
      ...drawn.sources,
    },
    // Names stay readable on top of our lines.
    layers: [...base.slice(0, firstName), ...drawn.layers, ...base.slice(firstName)],
  };
}
