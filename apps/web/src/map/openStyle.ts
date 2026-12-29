import type {
  ExpressionSpecification,
  LayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import {
  cityMap,
  highSpeedRail,
  mapColour,
  mapGrounds,
  outdoorsMap,
  railway,
  type MapLook,
} from "../design/tokens.ts";
import { isLineSelected, lineStyle } from "./lineStyle.ts";
import { arcLatLngs } from "./projection.ts";
import type { MapLine } from "./types.ts";

// The open map's style (ADR 0005): OpenFreeMap's OpenStreetMap tiles in grey, with few names, so
// the trip is the darkest thing on it, or in colours, also ones for nature and for towns, and with
// public transport, for who picks that (design language, Map layers). Lines are part of the style: MapLibre
// applies just the difference when they change.

const TILES = "https://tiles.openfreemap.org";
/** Heights of the ground, for the shade of the hills. The whole world has them up to zoom 12. */
const HEIGHTS = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp";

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
const isRailway: ExpressionSpecification = ["all", isClass("rail"), ["!", ["has", "service"]]];
const isSiding: ExpressionSpecification = ["all", isClass("rail"), ["has", "service"]];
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

/** Widths in px for railways: between towns, in a town, and at zoom 18. */
const townwards = (between: number, town: number, z18: number): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  10.5,
  between,
  12,
  town,
  18,
  z18,
];

const townFade: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 10.5, 1, 12, 0];

/** What the map shows besides the trip. */
export type StyleLayers = {
  transport: boolean;
  /** Where the world's high-speed railways are (high-speed-rail.json); with public transport. */
  highSpeedUrl?: string;
  /** Where the lines are (transitGeoJson), once they are known. */
  transitUrl?: string | null;
};

const LINES = "transit-lines";
const HILLS = "hills";
const HIGH_SPEED = "high-speed-rail";

function baseLayers(
  look: MapLook,
  { transport, transitUrl, highSpeedUrl }: StyleLayers,
  named: readonly string[],
): LayerSpecification[] {
  const c = mapColour(look);
  /** Any ground but the greys. */
  const natural = look.style && look.style !== "quiet" ? mapGrounds[look.style][look.mode] : null;
  const outdoors =
    look.style === "outdoors" ? { ...mapGrounds.outdoors[look.mode], ...outdoorsMap[look.mode] } : null;
  const city = look.style === "city" ? cityMap[look.mode] : null;
  const source = "osm";
  /** A plain area of land, not in the greys. */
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
    ...(city
      ? [
          area("works", "landuse", city.works, "industrial", "railway", "garages"),
          area(
            "campus",
            "landuse",
            city.campus,
            "school",
            "university",
            "college",
            "kindergarten",
            "hospital",
          ),
          area("shops", "landuse", city.shops, "commercial", "retail"),
        ]
      : []),
    ...(natural
      ? [
          area("farmland", "landcover", natural.farmland, "farmland"),
          area("grass", "landcover", natural.grass, "grass"),
          area("cemetery", "landuse", natural.grass, "cemetery"),
          area("wood", "landcover", natural.wood, "wood"),
          area("sand", "landcover", natural.sand, "sand"),
        ]
      : []),
    ...(outdoors
      ? [
          area("wetland", "landcover", outdoors.wetland, "wetland"),
          area("rock", "landcover", outdoors.rock, "rock"),
          area("ice", "landcover", outdoors.ice, "ice"),
          {
            id: "hills",
            type: "hillshade",
            source: HILLS,
            paint: {
              "hillshade-shadow-color": outdoors.shade,
              "hillshade-highlight-color": outdoors.lit,
              "hillshade-accent-color": outdoors.shade,
              // Close up the heights are too coarse to say much.
              "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 5, 0.2, 10, 0.28, 15, 0.2],
            },
          } satisfies LayerSpecification,
          {
            id: "reserve",
            type: "line",
            source,
            "source-layer": "park",
            minzoom: 6,
            filter: ["!=", ["geometry-type"], "Point"],
            paint: {
              "line-color": outdoors.parkName,
              "line-opacity": 0.45,
              "line-width": width(1, 1.6, 2.5),
              "line-dasharray": [4, 2],
            },
          } satisfies LayerSpecification,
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
      minzoom: city ? 13 : 14,
      paint: {
        "fill-color": natural?.building ?? c.road,
        ...(city && { "fill-outline-color": city.edge }),
        "fill-opacity": city
          ? ["interpolate", ["linear"], ["zoom"], 13, 0.4, 15, 1]
          : ["interpolate", ["linear"], ["zoom"], 14, 0, 16, natural ? 0.9 : 0.35],
      },
    },
    {
      id: "path",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: outdoors ? 12 : 14,
      filter: isClass("path", "track"),
      layout: outdoors ? {} : round,
      paint: {
        "line-color": outdoors?.path ?? natural?.casing ?? c.road,
        "line-width": outdoors ? width(0.5, 1.5, 3) : width(0, 0.8, 4),
        "line-dasharray": outdoors ? [3, 1.5] : [2, 1.5],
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
    ...(city
      ? [
          {
            id: "minor-road-casing",
            type: "line",
            source,
            "source-layer": "transportation",
            minzoom: 13,
            filter: isClass("minor", "service", "tertiary"),
            layout: round,
            paint: { "line-color": city.edge, "line-width": width(0.6, 3, 16) },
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
      // Clearly lighter than the Hops behind you, which are grey as well.
      id: "rail",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 8,
      // With public transport this is only sidings, and subways and trams ("transit") until their lines
      // are known; the railways are drawn below.
      filter: !transport
        ? isClass("rail", "transit")
        : transitUrl
          ? isSiding
          : ["any", isClass("transit"), isSiding],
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
    // Railways: violet between towns, and the thin grey of before in a town, where the subways have the
    // colours. The tiles have them from zoom 8.
    ...(transport
      ? [
          {
            id: "railway-casing",
            type: "line",
            source,
            "source-layer": "transportation",
            minzoom: 8,
            filter: isRailway,
            layout: { "line-join": "round" },
            paint: { "line-color": natural ? c.ground : c.land, "line-width": townwards(3.4, 2.8, 5) },
          } satisfies LayerSpecification,
          {
            id: "railway",
            type: "line",
            source,
            "source-layer": "transportation",
            minzoom: 8,
            filter: isRailway,
            layout: { "line-join": "round" },
            paint: {
              "line-color": ["interpolate", ["linear"], ["zoom"], 10.5, railway[look.mode], 12, c.muted],
              "line-opacity": ["interpolate", ["linear"], ["zoom"], 10.5, 1, 12, 0.6],
              "line-width": townwards(2, 1.4, 3),
            },
          } satisfies LayerSpecification,
        ]
      : []),
    // The fast ones on top, also from afar, where the tiles have no railways. In a town they are grey
    // like the others: this path is too coarse there.
    ...(transport && highSpeedUrl
      ? [
          {
            id: "high-speed-casing",
            type: "line",
            source: HIGH_SPEED,
            maxzoom: 12,
            layout: round,
            paint: {
              "line-color": natural ? c.ground : c.land,
              "line-opacity": townFade,
              "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.8, 8, 4.4],
            },
          } satisfies LayerSpecification,
          {
            id: "high-speed",
            type: "line",
            source: HIGH_SPEED,
            maxzoom: 12,
            layout: round,
            paint: {
              "line-color": highSpeedRail[look.mode],
              "line-opacity": townFade,
              "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1, 8, 2.8],
            },
          } satisfies LayerSpecification,
        ]
      : []),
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
    ...(outdoors
      ? [
          {
            id: "peak-name",
            type: "symbol",
            source,
            "source-layer": "mountain_peak",
            minzoom: 9,
            filter: [
              "all",
              isClass("peak", "volcano"),
              ["has", "name"],
              ["<=", ["get", "rank"], ["step", ["zoom"], 1, 11, 3, 13, 100]],
              ...unnamed,
            ],
            layout: {
              ...name(11),
              "text-field": [
                "concat",
                "▲\n",
                names("\n"),
                ["case", ["has", "ele"], ["concat", "\n", ["to-string", ["get", "ele"]], " m"], ""],
              ],
            },
            paint: { "text-color": outdoors.peak, "text-halo-color": c.land, "text-halo-width": 1.2 },
          } satisfies LayerSpecification,
          {
            id: "reserve-name",
            type: "symbol",
            source,
            "source-layer": "park",
            minzoom: 8,
            filter: ["all", ["==", ["geometry-type"], "Point"], ...unnamed],
            layout: name(11),
            paint: { "text-color": outdoors.parkName, "text-halo-color": c.land, "text-halo-width": 1.2 },
          } satisfies LayerSpecification,
          {
            // Where a walk leads to, or a night is spent.
            id: "outdoor-name",
            type: "symbol",
            source,
            "source-layer": "poi",
            minzoom: 13,
            filter: [
              "all",
              [
                "match",
                ["get", "subclass"],
                ["alpine_hut", "wilderness_hut", "camp_site", "viewpoint"],
                true,
                false,
              ],
              ...unnamed,
            ],
            layout: name(11),
            paint: { "text-color": outdoors.path, "text-halo-color": c.land, "text-halo-width": 1.2 },
          } satisfies LayerSpecification,
        ]
      : []),
    ...(city
      ? [
          {
            id: "sight-name",
            type: "symbol",
            source,
            "source-layer": "poi",
            minzoom: 14,
            filter: [
              "all",
              isClass("attraction", "museum", "castle", "art_gallery", "monument", "stadium", "zoo"),
              // Statues, murals and shops for art are in there as well.
              ["match", ["get", "subclass"], ["artwork", "art"], false, true],
              ["<=", ["get", "rank"], ["step", ["zoom"], 5, 15, 20, 16, 100]],
              ...unnamed,
            ],
            layout: name(11),
            paint: { "text-color": city.sight, "text-halo-color": c.land, "text-halo-width": 1.2 },
          } satisfies LayerSpecification,
        ]
      : []),
    {
      id: "road-name",
      type: "symbol",
      source,
      "source-layer": "transportation_name",
      minzoom: city ? 13.5 : 15,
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
          ["all", isClass("village"), [">=", ["zoom"], outdoors ? 11 : 12]],
          ["all", isClass("suburb"), [">=", ["zoom"], city ? 11 : 12]],
          ["all", isClass("quarter", "neighbourhood"), [">=", ["zoom"], city ? 13 : 14]],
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
      ...(look.style === "outdoors" && {
        [HILLS]: { type: "raster-dem", tiles: [HEIGHTS], tileSize: 512, maxzoom: 12, encoding: "terrarium" },
      }),
      ...(layers.transport &&
        layers.highSpeedUrl && { [HIGH_SPEED]: { type: "geojson", data: layers.highSpeedUrl } }),
      ...(layers.transitUrl && { [LINES]: { type: "geojson", data: layers.transitUrl } }),
      ...drawn.sources,
    },
    // Names stay readable on top of our lines.
    layers: [...base.slice(0, firstName), ...drawn.layers, ...base.slice(firstName)],
  };
}
