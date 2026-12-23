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

/** The four colours of coloured Stops, in turn: green, magenta, ochre, teal. */
export const stopColours = {
  light: ["#1B7F3B", "#B0189B", "#8A6A00", "#00717A"],
  dark: ["#57C27A", "#F58BD6", "#D9BC3F", "#3FCBC6"],
} as const;

/** Which of the four colours a Stop takes, 1–4: for `data-stop`, read by tokens.css. */
export const stopTone = (stopNumber: number) => ((stopNumber - 1) % 4) + 1;

/** How the page is drawn: light or dark, and whether Stops are coloured (a personal setting). */
export type Look = { mode: ColourMode; colouredStops: boolean };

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
