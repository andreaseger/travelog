/**
 * Quiet design tokens: see docs/design/design-language.md.
 * Components use the CSS variables in tokens.css. This file holds the raw values for places CSS
 * can't reach: the map's style and lines, and tests. Values mirror tokens.css; change both together.
 */

export const colour = {
  light: {
    ground: "#FFFFFF",
    panel: "#F4F4F4",
    ink: "#111111",
    muted: "#5A5A5A",
    line: "#E2E2E2",
    rule: "#858585",
    past: "#8F8F8F",
    free: "#DCDCDC",
    now: "#2B50FF",
    onNow: "#FFFFFF",
    problem: "#C4231A",
    onProblem: "#FFFFFF",
    problemTint: "#FCEBE9",
    land: "#EDEDED",
    sea: "#FAFAFA",
    road: "#FFFFFF",
  },
  dark: {
    ground: "#101010",
    panel: "#212121",
    ink: "#EDEDED",
    muted: "#A8A8A8",
    line: "#2C2C2C",
    rule: "#7A7A7A",
    past: "#6E6E6E",
    free: "#3A3A3A",
    now: "#8FA2FF",
    onNow: "#101010",
    problem: "#FF7D73",
    onProblem: "#101010",
    problemTint: "#2E1614",
    land: "#1F1F1F",
    sea: "#141414",
    road: "#2C2C2C",
  },
} as const;

export type ColourMode = keyof typeof colour;
export type ColourRole = keyof (typeof colour)["light"];

/** The map's own ground, a choice of this device: our greys, or one with colours. */
export type MapStyle = "quiet" | "natural" | "outdoors" | "city";

/**
 * The colours of each ground but the greys, which are above. Only the map's ground has them. What is
 * behind you gets a stronger grey there, to show on green and blue.
 */
export const mapGrounds = {
  /** Colours for everything, nothing in front. */
  natural: {
    light: {
      past: "#6F6F6F",
      land: "#F3F1EA",
      sea: "#A9D3EA",
      road: "#FFFFFF",
      casing: "#DCD6C6",
      building: "#E4DFD3",
      wood: "#B4D6A0",
      grass: "#CFE6B8",
      sand: "#F0E4BD",
      farmland: "#EBECCF",
      waterName: "#2F6F93",
      parkName: "#3F7030",
    },
    dark: {
      past: "#858585",
      land: "#1D1E1B",
      sea: "#132C3B",
      road: "#363630",
      casing: "#121310",
      building: "#2A2A26",
      wood: "#22351E",
      grass: "#27361F",
      sand: "#383322",
      farmland: "#25271C",
      waterName: "#7DB3D3",
      parkName: "#92BF80",
    },
  },
  /** For nature: what grows there, under the shade of the hills. */
  outdoors: {
    light: {
      past: "#666666",
      land: "#F4F1E4",
      sea: "#9CCBE6",
      road: "#FFFFFF",
      casing: "#CFC6AE",
      building: "#D8CFBD",
      wood: "#B5D3A0",
      grass: "#D6E6B9",
      sand: "#F2E3B3",
      farmland: "#EEEDD0",
      waterName: "#22658A",
      parkName: "#2F6424",
    },
    dark: {
      past: "#8C8C8C",
      land: "#1F211B",
      sea: "#112F42",
      road: "#3C3B32",
      casing: "#11120E",
      building: "#33322A",
      wood: "#294423",
      grass: "#32462A",
      sand: "#3D3722",
      farmland: "#282B1D",
      waterName: "#7DB3D3",
      parkName: "#92BF80",
    },
  },
  /** For towns: streets and blocks stand out, green and water stay pale. */
  city: {
    light: {
      past: "#707070",
      land: "#F1F0EE",
      sea: "#BFDCEC",
      road: "#FFFFFF",
      casing: "#C9C6C0",
      building: "#DBD7D0",
      wood: "#CDE3C0",
      grass: "#D8EACB",
      sand: "#F0E9D0",
      farmland: "#EDEEE2",
      waterName: "#2F6F93",
      parkName: "#3F7030",
    },
    dark: {
      past: "#868686",
      land: "#1B1B1C",
      sea: "#142835",
      road: "#3A3A3D",
      casing: "#101011",
      building: "#2D2D30",
      wood: "#1F2E1D",
      grass: "#22321F",
      sand: "#302D22",
      farmland: "#20221C",
      waterName: "#7DB3D3",
      parkName: "#92BF80",
    },
  },
} as const;

/** What only "outdoors" draws: bare ground, paths and the shade of the hills. */
export const outdoorsMap = {
  light: {
    rock: "#DEDAD0",
    ice: "#EAF4F8",
    wetland: "#C6DFD0",
    path: "#96581F",
    peak: "#6B4423",
    shade: "#6F6A55",
    lit: "#FFFFFF",
  },
  dark: {
    rock: "#33322E",
    ice: "#34424A",
    wetland: "#1F3530",
    path: "#CF9A63",
    peak: "#D9B48C",
    shade: "#000000",
    lit: "#7D7C6C",
  },
} as const;

/** What only "city" draws: what a block is for. */
export const cityMap = {
  light: { shops: "#F6E6DA", works: "#E6E4EA", campus: "#F0EBD2", sight: "#7A4A1E", edge: "#C2BCB2" },
  dark: { shops: "#30261F", works: "#25252C", campus: "#2B2A1F", sight: "#D9B48C", edge: "#3E3E42" },
} as const;

/** Railways between towns with the layer "Public transport": far from the blue of now and the red of a problem. */
export const railway = { light: "#7A3E9D", dark: "#B088D0" } as const;
/** The high-speed ones among them. */
export const highSpeedRail = { light: "#00857A", dark: "#5CC4B8" } as const;

/** The four colours of coloured Stops, in turn: green, magenta, ochre, teal. */
export const stopColours = {
  light: ["#1B7F3B", "#B0189B", "#8A6A00", "#00717A"],
  dark: ["#57C27A", "#F58BD6", "#D9BC3F", "#3FCBC6"],
} as const;

/** Which of the four colours a Stop takes, 1–4: for `data-stop`, read by tokens.css. */
export const stopTone = (stopNumber: number) => ((stopNumber - 1) % 4) + 1;

/** How the page is drawn: light or dark, and whether Stops are coloured (a personal setting). */
export type Look = { mode: ColourMode; colouredStops: boolean };
/** The same for a map, which has a ground of its own (a choice of this device). */
export type MapLook = Look & { style?: MapStyle };

/** The colours a map draws with. */
export const mapColour = ({ mode, style = "quiet" }: MapLook) =>
  style === "quiet" ? colour[mode] : { ...colour[mode], ...mapGrounds[style][mode] };

/** The raw colour of what belongs to a Stop, for maps that draw on canvas: ink unless Stops are coloured. */
export function stopColour(stopNumber: number, { mode, colouredStops }: Look): string {
  return colouredStops ? stopColours[mode][stopTone(stopNumber) - 1]! : colour[mode].ink;
}

export const font = {
  ui: "Inter Variable",
  icons: "Material Symbols Sharp",
  localScript: {
    ja: "Noto Sans JP Variable",
    ko: "Noto Sans KR Variable",
    "zh-Hans": "Noto Sans SC Variable",
  },
} as const;

/** Lower bounds in CSS px. */
export const breakpoints = { phone: 0, tablet: 600, desktop: 1024, wide: 1440 } as const;

/** Material Symbols Sharp names, weight 400. Filled only on map markers. */
export const ideaCategoryIcons = {
  food: "restaurant",
  cafe: "local_cafe",
  bar: "nightlife",
  temple: "temple_buddhist",
  museum: "museum",
  park: "park",
  hike: "hiking",
  diving: "scuba_diving",
  beach: "beach_access",
  viewpoint: "landscape",
  shopping: "shopping_bag",
  activity: "attractions",
  photoSpot: "photo_camera",
  stay: "bed",
} as const;

export const transportIcons = {
  train: "train",
  metro: "subway",
  bus: "directions_bus",
  flight: "flight",
  ferry: "directions_boat",
  taxi: "local_taxi",
  car: "directions_car",
  walk: "directions_walk",
  bike: "directions_bike",
} as const;
