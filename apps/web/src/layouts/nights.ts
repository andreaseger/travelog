import { addDays } from "@travelog/domain/rules";
import type { BookingStatus } from "../components/StatusMark.tsx";
import type { Overview } from "../data/trip.ts";

type Whole = Overview["stops"][number];
type Stop = Pick<Whole, "arriveDate" | "departDate"> & {
  stays: readonly Pick<Whole["stays"][number], "checkInDate" | "checkOutDate" | "bookingStatus">[];
};

/** One night of a Stop as a block: the more certain the bed, the more ink. */
export type Night = {
  /** The date you go to bed. */
  date: string;
  /** Booked is filled, planned outlined, no bed yet dotted. */
  bed: "booked" | "planned" | "none";
  when?: "past" | "tonight";
};

const certainty: Partial<Record<BookingStatus, Night["bed"]>> = {
  booked: "booked",
  // Nothing left to book is as certain.
  noBooking: "booked",
  planned: "planned",
};

/** The nights of a Stop, each with the most certain of the Stays that cover it. */
export function stopNights(stop: Stop, today: string): Night[] {
  const nights: Night[] = [];
  for (let date = stop.arriveDate; date < stop.departDate; date = addDays(date, 1)) {
    const beds = stop.stays
      .filter((s) => s.checkInDate <= date && date < s.checkOutDate)
      .map((s) => certainty[s.bookingStatus as BookingStatus] ?? "none");
    nights.push({
      date,
      bed: beds.includes("booked") ? "booked" : beds.includes("planned") ? "planned" : "none",
      when: date < today ? "past" : date === today ? "tonight" : undefined,
    });
  }
  return nights;
}

/** The narrowest a block gets, and what stands between two, in px. */
const BLOCK = 6;
const BLOCK_GAP = 2;
/** Between two Stops, in px. */
export const STOP_GAP = 8;

export type StopWidths = {
  nights: number;
  /** Of its number and name, and of its number alone, in px. */
  named: number;
  bare: number;
  /** Shown before the others: where you are. */
  first?: boolean;
};

/**
 * Which Stops of the night bar have room for their name in `width` px, and the least each needs. Every
 * Stop keeps its number and its nights; what is left goes to names, the longest Stops first. If even
 * that doesn't fit, the bar is wider than its place and scrolls.
 */
export function fitNames(stops: readonly StopWidths[], width: number): { named: boolean; min: number }[] {
  const nights = (s: StopWidths) => s.nights * (BLOCK + BLOCK_GAP) - BLOCK_GAP;
  const fit = stops.map((s) => ({ named: false, min: Math.max(s.bare, nights(s)) }));
  let left = width - fit.reduce((sum, f) => sum + f.min, 0) - STOP_GAP * Math.max(0, stops.length - 1);
  const order = stops
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Number(b.s.first ?? false) - Number(a.s.first ?? false) || b.s.nights - a.s.nights);
  for (const { s, i } of order) {
    const more = Math.max(0, s.named - fit[i]!.min);
    // Where you are is named even if the bar scrolls for it.
    if (more > left && !s.first) continue;
    fit[i] = { named: true, min: fit[i]!.min + more };
    left -= more;
  }
  return fit;
}

/** Inside a Stop, in px: the block of All, the narrowest a day gets, and a day with all its words. */
const ALL = 64;
const DAY = 40;
const FULL_DAY = 60;

/**
 * How wide each day of a Stop gets in `width` px, and whether the Stops beside it have room for their
 * names. The days come first: the names go before a day gets too narrow for its words.
 */
export function fitDays({
  width,
  days,
  all,
  neighbours,
}: {
  width: number;
  days: number;
  /** Whether All stands before the days. */
  all: boolean;
  /** What the previous and next Stop need, with their names and without. */
  neighbours: readonly { named: number; bare: number }[];
}): { dayWidth: number; named: boolean } {
  const dayWidth = (which: "named" | "bare") => {
    const beside = neighbours.reduce((sum, n) => sum + n[which] + STOP_GAP, 0);
    const free = width - beside - (all ? ALL + STOP_GAP : 0) - STOP_GAP * Math.max(0, days - 1);
    return free / Math.max(1, days);
  };
  const named = dayWidth("named") >= FULL_DAY;
  return { named, dayWidth: Math.max(DAY, dayWidth(named ? "named" : "bare")) };
}
