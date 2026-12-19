import type { BookingStatus, SegmentMode } from "../schema/trip.ts";

export const SEGMENT_MODE_LABEL: Record<SegmentMode, string> = {
  flight: "Flight",
  train: "Train",
  bus: "Bus",
  ferry: "Ferry",
  car: "Car",
};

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
 * The modes a Leg shows: its selected Leg Option's. With none selected, every mode its Leg Options
 * show (once each, cancelled ones left out) as `tentative`, so an undecided Leg reads "train or bus".
 */
export function legModes(
  options: readonly (ModeOption & { id: string; bookingStatus: BookingStatus })[],
  selectedOptionId: string | null,
): { modes: SegmentMode[]; tentative: boolean } {
  const selected = options.find((o) => o.id === selectedOptionId);
  if (selected) return { modes: legOptionModes(selected), tentative: false };
  const modes = options.filter((o) => o.bookingStatus !== "cancelled").flatMap(legOptionModes);
  return { modes: [...new Set(modes)], tentative: true };
}
