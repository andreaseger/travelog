import type { LegBookingStatus, SegmentMode } from "../schema/trip.ts";

export const SEGMENT_MODE_LABEL: Record<SegmentMode, string> = {
  flight: "Flight",
  train: "Train",
  bus: "Bus",
  ferry: "Ferry",
  car: "Car",
};

/** What to book, in a To-do: "Book the train Seoul → Busan". Null when nothing says the mode. */
export function bookingModeWords(modes: readonly SegmentMode[]): string | null {
  const words = [...new Set(modes)].map((m) => SEGMENT_MODE_LABEL[m].toLowerCase());
  if (words.length === 0) return null;
  return words.length === 1 ? words[0]! : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

type ModeOption = { mode: SegmentMode | null; segments: readonly { mode: SegmentMode }[] };

/**
 * The modes a Leg Option shows: the mode it is tagged with, else its Segments' modes in order. A
 * tag is how you say "ideally the train" before anything is booked.
 */
export function legOptionModes(option: ModeOption): SegmentMode[] {
  return option.mode ? [option.mode] : option.segments.map((s) => s.mode);
}

/**
 * The title a Leg Option gets when nobody gave it one: its modes' names ("Train", "Ferry + Train"),
 * or null when it has no mode to name.
 */
export function defaultOptionTitle(option: ModeOption): string | null {
  const modes = [...new Set(legOptionModes(option))];
  return modes.length ? modes.map((m) => SEGMENT_MODE_LABEL[m]).join(" + ") : null;
}

/**
 * The modes a Leg shows: its selected Leg Option's, or those of the ones chosen for its rides, in
 * order. With none selected, every mode its Leg Options
 * show (once each, cancelled ones left out) as `tentative`, so an undecided Leg reads "train or bus".
 */
export function legModes(
  options: readonly (ModeOption & { id: string; bookingStatus: LegBookingStatus })[],
  selectedOptionId: string | null | readonly string[],
): { modes: SegmentMode[]; tentative: boolean } {
  const ids = typeof selectedOptionId === "string" ? [selectedOptionId] : (selectedOptionId ?? []);
  const [selected, ...others] = ids.flatMap((id) => options.find((o) => o.id === id) ?? []);
  if (selected) {
    const modes = [selected, ...others].flatMap(legOptionModes);
    return { modes: others.length ? modes.filter((m, i) => m !== modes[i - 1]) : modes, tentative: false };
  }
  const modes = options.filter((o) => o.bookingStatus !== "cancelled").flatMap(legOptionModes);
  return { modes: [...new Set(modes)], tentative: true };
}

/**
 * Whether a Leg is a flight (drawn as an arc, and with nothing on the way): its selected Leg Option flies somewhere, or, with none
 * chosen yet, every Leg Option it has would fly.
 */
export function legFlies(leg: { modes: readonly string[]; modesTentative: boolean }): boolean {
  if (leg.modesTentative) return leg.modes.length > 0 && leg.modes.every((m) => m === "flight");
  return leg.modes.includes("flight");
}
