import type { TransitLine } from "../data/transit.ts";

// Lines keep the colour of their signs, as far as it can be seen on the map's ground.

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function luminance(colour: string) {
  const [r, g, b] = rgb(colour).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast of two colours, 1 to 21 (WCAG). */
export function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** A line has to stand out from the ground, but is no text. */
const ENOUGH = 2;

/** The colour, mixed with ink until it shows on the ground: yellow on light, navy on dark. */
export function visibleOn(colour: string, ground: string, ink: string): string {
  const [from, to] = [rgb(colour), rgb(ink)];
  for (let share = 0; share < 1; share += 0.05) {
    const mixed = hex(from.map((v, i) => v + (to[i]! - v) * share) as Rgb);
    if (contrast(mixed, ground) >= ENOUGH) return mixed;
  }
  return ink;
}

/** What the map's style draws: one feature per line, with its colour and that of the ref on it. */
export function transitGeoJson(
  lines: readonly TransitLine[],
  { land, ink, muted }: { land: string; ink: string; muted: string },
) {
  return {
    type: "FeatureCollection",
    features: lines.map(({ ref, colour, paths }) => {
      const own = colour ? visibleOn(colour, land, ink) : muted;
      const onIt = contrast(own, "#ffffff") >= contrast(own, "#111111") ? "#ffffff" : "#111111";
      return {
        type: "Feature",
        properties: { ref: ref ?? "", colour: own, onIt },
        geometry: { type: "MultiLineString", coordinates: paths },
      };
    }),
  };
}
