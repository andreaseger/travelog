import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { mapStyle, type ColourMode } from "../design/tokens.ts";
import { isLineSelected, lineStyle } from "./lineStyle.ts";
import { arcLatLngs } from "./projection.ts";
import type { MapLine } from "./types.ts";

// The open map's style (ADR 0005): OpenFreeMap's OpenStreetMap tiles in the same greys as our other
// maps, so only Travelog's lines and markers carry colour. Lines are part of the style: MapLibre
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

function baseLayers(mode: ColourMode): LayerSpecification[] {
  const c = mapStyle[mode];
  const source = "osm";
  const text = { "text-color": c.label, "text-halo-color": c.ground, "text-halo-width": 1.5 };
  const round = { "line-cap": "round", "line-join": "round" } as const;
  return [
    { id: "ground", type: "background", paint: { "background-color": c.ground } },
    {
      id: "green",
      type: "fill",
      source,
      "source-layer": "landcover",
      filter: isClass("wood", "grass"),
      paint: { "fill-color": c.park, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0, 10, 1] },
    },
    { id: "park", type: "fill", source, "source-layer": "park", paint: { "fill-color": c.park } },
    {
      id: "water",
      type: "fill",
      source,
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"],
      paint: { "fill-color": c.water },
    },
    {
      id: "waterway",
      type: "line",
      source,
      "source-layer": "waterway",
      paint: { "line-color": c.water, "line-width": width(0.5, 2, 6) },
    },
    {
      id: "building",
      type: "fill",
      source,
      "source-layer": "building",
      minzoom: 14,
      paint: {
        "fill-color": c.minorRoad,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 16, 0.6],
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
      id: "rail",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 8,
      filter: isClass("rail", "transit"),
      paint: { "line-color": c.label, "line-opacity": 0.45, "line-width": width(0.6, 1.2, 3) },
    },
    {
      id: "major-road",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 5,
      filter: isClass("motorway", "trunk", "primary", "secondary"),
      layout: round,
      paint: { "line-color": c.road, "line-width": width(1, 4, 22) },
    },
    {
      id: "border",
      type: "line",
      source,
      "source-layer": "boundary",
      filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": c.label, "line-opacity": 0.4, "line-dasharray": [3, 2], "line-width": 1 },
    },
    {
      id: "road-name",
      type: "symbol",
      source,
      "source-layer": "transportation_name",
      minzoom: 14,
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
      minzoom: 12,
      filter: ["all", isClass("railway"), ["match", ["get", "subclass"], ["station", "halt"], true, false]],
      layout: {
        "text-field": names("\n"),
        "text-font": ["Noto Sans Bold"],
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
      filter: isClass("country", "state", "city", "town", "village", "suburb", "quarter", "neighbourhood"),
      layout: {
        "text-field": names("\n"),
        "text-font": [
          "match",
          ["get", "class"],
          ["country", "city"],
          ["literal", ["Noto Sans Bold"]],
          ["literal", ["Noto Sans Regular"]],
        ],
        "text-size": ["match", ["get", "class"], ["country", "city"], 14, ["state", "town"], 12, 11],
        "text-max-width": 8,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: text,
    },
  ];
}

/** Hops and Legs as one source and layer each, drawn by the shared `lineStyle`. */
function lineLayers(lines: readonly MapLine[], mode: ColourMode, selectedId: string | null | undefined) {
  const sources: StyleSpecification["sources"] = {};
  const layers: LayerSpecification[] = [];
  for (const line of lines) {
    if (line.path.length < 2) continue;
    const style = lineStyle(line, mode, isLineSelected(line, selectedId));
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
  mode: ColourMode,
  lines: readonly MapLine[],
  selectedId?: string | null,
): StyleSpecification {
  const drawn = lineLayers(lines, mode, selectedId);
  const base = baseLayers(mode);
  const firstName = base.findIndex((l) => l.type === "symbol");
  return {
    version: 8,
    glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
    sources: { osm: { type: "vector", url: `${TILES}/planet` }, ...drawn.sources },
    // Names stay readable on top of our lines.
    layers: [...base.slice(0, firstName), ...drawn.layers, ...base.slice(firstName)],
  };
}
