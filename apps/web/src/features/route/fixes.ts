import { dateSpan, longDayMonth, setStopDates } from "@travelog/domain/rules";
import type { Overview } from "../../data/trip.ts";
import { destinationName, stopName } from "./RouteTimeline.tsx";

/** New dates for Stops: only the ends given move. */
export type StopDates = { id: string; arriveDate?: string; departDate?: string }[];

/** One tap that makes the route follow a booking. */
export type StopFix = {
  dates: StopDates;
  /** "Start the Stop on 19 April" */
  label: string;
  /** What else changes: "Onomichi ends a night earlier". */
  effect: string | null;
  /** Why the server would refuse it, or null. */
  refused: string | null;
  /** The toast: "The Kyoto Stop now starts on 19 April, Onomichi ends a night earlier." */
  done: string;
};

type Dates = { arriveDate: string; departDate: string };
const DAY = 86_400_000;
const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const nights = (n: number) => (Math.abs(n) === 1 ? "a night" : `${Math.abs(n)} nights`);

/** "Onomichi ends a night earlier" */
function changeText(name: string, before: Dates, after: Dates): string {
  const arrive = between(before.arriveDate, after.arriveDate);
  const depart = between(before.departDate, after.departDate);
  if (arrive && depart) return `${name} is ${dateSpan(after.arriveDate, after.departDate)}`;
  const [verb, by] = arrive ? ["starts", arrive] : ["ends", depart];
  return `${name} ${verb} ${nights(by)} ${by < 0 ? "earlier" : "later"}`;
}

/** Nights between the first and the last Stop that no Stop covers. */
function openNights(stops: readonly Dates[]) {
  let open = 0;
  let end = stops[0]?.arriveDate ?? "";
  for (const stop of stops) {
    open += Math.max(0, between(end, stop.arriveDate));
    if (stop.departDate > end) end = stop.departDate;
  }
  return open;
}

/** Runs the server's own rule here first, so the button says what happens, or why it can't. */
function stopFix(overview: Overview, dates: StopDates, label: string): StopFix {
  const result = setStopDates({
    trip: overview.trip,
    stops: overview.stops.map((s) => ({ ...s, position: s.number - 1 })),
    destinationNames: new Map(overview.destinations.map((d) => [d.id, d.name])),
    stays: [],
    legs: [],
    options: [],
    segments: [],
    dates,
  });
  const main = overview.stops.find((s) => s.id === dates[0]!.id)!;
  const name = stopName(overview, main.id);
  if (!result.ok) return { dates, label, effect: null, refused: result.error, done: "" };

  const after = new Map(result.stops.map((s) => [s.id, s]));
  const others = overview.stops
    .filter((s) => s.id !== main.id && after.has(s.id))
    .map((s) => changeText(stopName(overview, s.id), s, after.get(s.id)!));
  const freed = openNights(overview.stops.map((s) => after.get(s.id) ?? s)) - openNights(overview.stops);
  if (freed > 0) others.push(`${freed === 1 ? "a night is" : `${freed} nights are`} left without a Stop`);
  const effect = others.join(", ") || null;
  const own = after.get(main.id) ?? main;
  const [arrives, departs] = [own.arriveDate !== main.arriveDate, own.departDate !== main.departDate];
  const now =
    arrives && departs
      ? `is now ${dateSpan(own.arriveDate, own.departDate)}`
      : arrives
        ? `now starts on ${longDayMonth(own.arriveDate)}`
        : `now ends on ${longDayMonth(own.departDate)}`;
  return {
    dates,
    label,
    effect,
    refused: null,
    done: `The ${name} Stop ${now}${effect ? `, ${effect}` : ""}.`,
  };
}

/** Makes a Stay's Stop reach over the Stay: the end that sticks out, or both. */
export function stayFix(overview: Overview, stayId: string): StopFix | null {
  const stop = overview.stops.find((s) => s.stays.some((st) => st.id === stayId));
  const stay = stop?.stays.find((st) => st.id === stayId);
  if (!stop || !stay) return null;
  const { checkInDate: from, checkOutDate: to } = stay;
  const apart = to <= stop.arriveDate || from >= stop.departDate;
  const early = apart || from < stop.arriveDate;
  const late = apart || to > stop.departDate;
  if (!early && !late) return null;
  const dates = [{ id: stop.id, ...(early && { arriveDate: from }), ...(late && { departDate: to }) }];
  const label =
    early && late
      ? `Make the Stop ${dateSpan(from, to)}`
      : early
        ? `Start the Stop on ${longDayMonth(from)}`
        : `End the Stop on ${longDayMonth(to)}`;
  return stopFix(overview, dates, label);
}

/**
 * Makes the Stops around a booked Leg follow it: the first ends when it departs, the next starts
 * when it arrives. Null for a Leg from Home, where the Trip's own dates decide.
 */
export function legFix(overview: Overview, legId: string): StopFix | null {
  const leg = overview.legs.find((l) => l.id === legId);
  const first = leg?.selected?.segments[0];
  const last = leg?.selected?.segments.at(-1);
  if (!leg?.fromStopId || !first || !last) return null;
  const dates: StopDates = [{ id: leg.fromStopId, departDate: first.departDate }];
  if (leg.toStopId) dates.push({ id: leg.toStopId, arriveDate: last.arriveDate });
  const { name } = destinationName(
    overview,
    overview.stops.find((s) => s.id === leg.fromStopId)!.destinationId,
  );
  return stopFix(overview, dates, `End ${name} on ${longDayMonth(first.departDate)}`);
}
