/** Rough width of a character of a station name (Overpass 700 at 11 px), in px. */
const CHAR_WIDTH = 6.6;
/** Space kept between two labels on the same row, in px. */
const GAP = 8;
/** A shortened name needs room for about six characters to still be read; below that, codes. */
const MIN_NAME_ROOM = 44;

export type StripLabelMode =
  /** Every name fits under its own station. */
  | "row"
  /** Names alternate above and below the line, each with two stations' room, shortened if needed. */
  | "alternate"
  /** Three-letter codes, alternating above and below. */
  | "codes"
  /** No room for labels: names show on hover and focus only. */
  | "none";

export type StripLabel = {
  text: string;
  /** Widest the label may be, in px. */
  room: number;
  row: "above" | "below";
  /** The ends line up with the strip's edges so their labels never stick out. */
  anchor: "start" | "centre" | "end";
};

const textWidth = (text: string) => text.length * CHAR_WIDTH + 4;

/**
 * A short code for a station: the initials of a name of several words (`Hong Kong` → `HK`),
 * otherwise its first three letters (`Chengdu` → `CHE`).
 */
export function stationCode(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[\s\-/]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (words.length === 0) return "";
  const code = words.length > 1 ? words.map((w) => w[0]).join("") : words[0]!;
  return code.slice(0, 3).toUpperCase();
}

/**
 * How the route strip labels its stations in `width` px. Names go under the stations while they
 * fit; then they alternate above and below the line so each gets two stations' room; then they
 * become codes; with no room even for those, the names show on hover and focus only.
 */
export function stripLabels(
  names: readonly string[],
  width: number,
): { mode: StripLabelMode; labels: StripLabel[] } {
  const n = names.length;
  const slot = n > 0 ? width / n : 0;
  if (n > 0 && names.every((name) => textWidth(name) <= slot - GAP)) {
    return {
      mode: "row",
      labels: names.map((text) => ({ text, room: slot - GAP, row: "below", anchor: "centre" })),
    };
  }
  // Alternating rows: a label may reach halfway to the next station but one on its row. The ends
  // start at the strip's edge instead of their station, a half slot further out.
  const room = (i: number) => (n <= 2 ? width : i === 0 || i === n - 1 ? 1.5 * slot - GAP : 2 * slot - GAP);
  const narrowest = n <= 2 ? width : 2 * slot - GAP;
  const mode: StripLabelMode =
    narrowest >= MIN_NAME_ROOM ? "alternate" : narrowest >= textWidth("WWW") ? "codes" : "none";
  return {
    mode,
    labels: names.map((name, i) => ({
      text: mode === "codes" ? stationCode(name) : mode === "none" ? "" : name,
      room: Math.max(0, room(i)),
      row: i % 2 === 0 ? "above" : "below",
      anchor: n > 1 && i === 0 ? "start" : n > 1 && i === n - 1 ? "end" : "centre",
    })),
  };
}
