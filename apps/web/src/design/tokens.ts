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

/**
 * The map in natural colours, the layer you can pick instead of the greys above. Only the map's ground
 * has them. What is behind you gets a stronger grey there, to show on green and blue.
 */
export const naturalMap = {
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
} as const;

/** The four colours of coloured Stops, in turn: green, magenta, ochre, teal. */
export const stopColours = {
  light: ["#1B7F3B", "#B0189B", "#8A6A00", "#00717A"],
  dark: ["#57C27A", "#F58BD6", "#D9BC3F", "#3FCBC6"],
} as const;

/** Which of the four colours a Stop takes, 1–4: for `data-stop`, read by tokens.css. */
export const stopTone = (stopNumber: number) => ((stopNumber - 1) % 4) + 1;

/** How the page is drawn: light or dark, and whether Stops are coloured (a personal setting). */
export type Look = { mode: ColourMode; colouredStops: boolean };
/** The same for a map, which can have natural colours (a choice of this device). */
export type MapLook = Look & { natural?: boolean };

/** The colours a map draws with. */
export const mapColour = ({ mode, natural }: MapLook) =>
  natural ? { ...colour[mode], ...naturalMap[mode] } : colour[mode];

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
