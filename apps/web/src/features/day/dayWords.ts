import { useNearness } from "../nearness.ts";
import { plural } from "../route/format.ts";
import type { DayContext, TripDay } from "./context.ts";

/** What a day holds, in a word: "Travel", "Nara", "2 Visits", "Free". */
export function useDayWords(ctx: DayContext): (day: TripDay) => string {
  const { outings } = useNearness(ctx.tripId, ctx.overview);
  return (day) =>
    day.isTravelDay
      ? "Travel"
      : (outings.get(day.date)?.[0]?.area.name ?? (day.visits ? plural(day.visits, "Visit") : "Free"));
}
