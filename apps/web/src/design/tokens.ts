/**
 * Transit design tokens: see docs/design/design-language.md.
 * Components use the CSS variables in tokens.css. This file holds the raw
 * values for places CSS can't reach: the Google map style, map markers drawn
 * on canvas, and tests. Values mirror tokens.css; change both together.
 */

export const colour = {
  light: {
    ground: "#FFFFFF",
    panel: "#F2F4F6",
    ink: "#0F1216",
    muted: "#4E5662",
    line: "#D8DDE3",
    lineStrong: "#7D8590",
    signBlue: "#0050AA",
    signBlueHover: "#003A7D",
    onSignBlue: "#FFFFFF",
    signYellow: "#FFC20E",
    onSignYellow: "#0F1216",
    focus: "#0050AA",
    booked: "#00703A",
    onBooked: "#FFFFFF",
    planned: "#9A4F00",
    conflict: "#C8102E",
    onConflict: "#FFFFFF",
    cancelled: "#4E5662",
    infoTint: "#E5EEF8",
    conflictTint: "#FDE4E7",
  },
  dark: {
    ground: "#0B0D10",
    panel: "#171B21",
    ink: "#F2F4F7",
    muted: "#A3ACB8",
    line: "#2A3039",
    lineStrong: "#636C79",
    signBlue: "#62A8FF",
    signBlueHover: "#8CC0FF",
    onSignBlue: "#03101F",
    signYellow: "#FFC20E",
    onSignYellow: "#0F1216",
    focus: "#FFC20E",
    booked: "#3DDC84",
    onBooked: "#0B0D10",
    planned: "#FFB547",
    conflict: "#FF5C6C",
    onConflict: "#0B0D10",
    cancelled: "#A3ACB8",
    infoTint: "#0E2238",
    conflictTint: "#3A1418",
  },
} as const;

export type ColourMode = keyof typeof colour;
export type ColourRole = keyof (typeof colour)["light"];

/**
 * Stop line colours, in assignment order. Stop n gets lineColours[(n - 1) % 12].
 * Each passes 4.6:1 with white text and 4.2:1 against the dark ground.
 */
export const lineColours = [
  { name: "Green", hex: "#018823" },
  { name: "Violet", hex: "#9B40FF" },
  { name: "Amber", hex: "#A96503" },
  { name: "Cyan", hex: "#058196" },
  { name: "Magenta", hex: "#D000CA" },
  { name: "Olive", hex: "#727B01" },
  { name: "Indigo", hex: "#5A60FF" },
  { name: "Vermilion", hex: "#CF4802" },
  { name: "Teal", hex: "#048474" },
  { name: "Rose", hex: "#E5016B" },
  { name: "Blue", hex: "#0178CE" },
  { name: "Red", hex: "#EB0027" },
] as const;

export function lineColourForStop(stopNumber: number) {
  return lineColours[(stopNumber - 1) % lineColours.length]!;
}

/** Greys for the Google cloud map style; only Travelog's own lines and markers carry colour. */
export const mapStyle = {
  light: {
    ground: "#ECEEF0",
    water: "#C9D6E0",
    park: "#DDE5DA",
    road: "#FFFFFF",
    minorRoad: "#F7F8F9",
    label: "#5E6672",
  },
  dark: {
    ground: "#14181D",
    water: "#0F2230",
    park: "#16241C",
    road: "#2A3039",
    minorRoad: "#1E232A",
    label: "#8D96A2",
  },
} as const;

/** How Hops and Legs are drawn on the map. */
export const mapLines = {
  hop: { walk: "dots", transit: { width: 6 }, car: { width: 4 } },
  leg: { booked: "solid", planned: "dashed", idea: "dotted", flight: "arc" },
} as const;

export const font = {
  ui: "Overpass Variable",
  mono: "Overpass Mono Variable",
  icons: "Material Symbols Sharp",
  localScript: {
    ja: "Noto Sans JP Variable",
    ko: "Noto Sans KR Variable",
    "zh-Hans": "Noto Sans SC Variable",
  },
} as const;

/** [size, line height] in px. */
export const typeScale = {
  desktop: {
    display: [56, 60],
    h1: [32, 36],
    h2: [22, 28],
    h3: [17, 24],
    body: [15, 22],
    small: [13, 18],
    label: [12, 16],
    monoLarge: [24, 28],
    mono: [14, 20],
  },
  phone: {
    display: [40, 44],
    h1: [26, 32],
    h2: [20, 26],
    h3: [17, 24],
    body: [16, 24],
    small: [14, 20],
    label: [12, 16],
    monoLarge: [28, 32],
    mono: [15, 20],
  },
} as const;

export const space = { 0.5: 2, 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48, 16: 64 } as const;
export const radius = { s: 2, m: 4, l: 6 } as const;

/** Chip sizes: m beside headings and in detail panes, s inside rows, lists and tables. */
export const chip = {
  m: { height: 28, fontSize: 12, icon: 16, paddingX: 10 },
  s: { height: 22, fontSize: 11, icon: 14, paddingX: 6 },
} as const;

/** Lower bounds in CSS px. */
export const breakpoints = { phone: 0, tablet: 600, desktop: 1024, wide: 1440 } as const;

export const motion = {
  press: 100,
  fade: 150,
  panel: 200,
  settle: 250,
  easeEnter: "cubic-bezier(0.2, 0, 0, 1)",
  easeExit: "cubic-bezier(0.3, 0, 1, 1)",
} as const;

/** Material Symbols Sharp names, weight 500. Pictograms use the filled style. */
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
