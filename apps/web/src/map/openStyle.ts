import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { colour, type ColourMode, type Look } from "../design/tokens.ts";
import { isLineSelected, lineStyle } from "./lineStyle.ts";
import { arcLatLngs } from "./projection.ts";
import type { MapLine } from "./types.ts";

// The open map's style (ADR 0005): OpenFreeMap's OpenStreetMap tiles in grey, with few names, so
// the trip is the darkest thing on it. Lines are part of the style: MapLibre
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

function baseLayers(mode: ColourMode, named: readonly string[]): LayerSpecification[] {
  const c = colour[mode];
  const source = "osm";
  const text = { "text-color": c.muted, "text-halo-color": c.land, "text-halo-width": 1.5 };
  const round = { "line-cap": "round", "line-join": "round" } as const;
  return [
    { id: "ground", type: "background", paint: { "background-color": c.land } },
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
        "fill-color": c.road,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 16, 0.35],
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
      paint: { "line-color": c.road, "line-width": width(0, 0.8, 4), "line-dasharray": [2, 1.5] },
    },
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
      // Clearly lighter than the Hops behind you, which are grey as well.
      id: "rail",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 8,
      filter: isClass("rail", "transit"),
      paint: { "line-color": c.past, "line-opacity": 0.25, "line-width": width(0.6, 1, 2) },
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
      minzoom: 13,
      filter: ["all", isClass("railway"), ["match", ["get", "subclass"], ["station", "halt"], true, false]],
      layout: {
        "text-field": names("\n"),
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-max-width": 8,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: text,
    },
    {
      id: "place-name",
      type: "symbol",
      source,
      "source-layer": "place",
      // Countries and cities from afar; smaller places only where you are close enough to walk.
      filter: [
        "all",
        // Our own markers name these.
        ["!", ["in", ["coalesce", ["get", "name:en"], ["get", "name"]], ["literal", [...named]]]],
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
        "text-field": names("\n"),
        "text-font": ["Noto Sans Regular"],
        "text-size": ["match", ["get", "class"], ["country", "city"], 13, 11],
        "text-max-width": 8,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: text,
    },
  ];
}

/** Hops and Legs as one source and layer each, drawn by the shared `lineStyle`. */
function lineLayers(lines: readonly MapLine[], look: Look, selectedId: string | null | undefined) {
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
  look: Look,
  lines: readonly MapLine[],
  selectedId?: string | null,
  /** Places our markers name already, so the map leaves their names out. */
  named: readonly string[] = [],
): StyleSpecification {
  const drawn = lineLayers(lines, look, selectedId);
  const base = baseLayers(look.mode, named);
  const firstName = base.findIndex((l) => l.type === "symbol");
  return {
    version: 8,
    glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
    sources: { osm: { type: "vector", url: `${TILES}/planet` }, ...drawn.sources },
    // Names stay readable on top of our lines.
    layers: [...base.slice(0, firstName), ...drawn.layers, ...base.slice(firstName)],
  };
}
