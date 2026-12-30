import type { DayPlan } from "../../data/day.ts";
import type { DayContext } from "../day/context.ts";
import { isVisit } from "../day/plan.ts";
import { daySearches } from "./searches.ts";
import { usePicture } from "./usePicture.tsx";

/** A day's own picture, or that of its first Visit with one. */
export function useDayPicture(
  ctx: DayContext,
  plan: DayPlan | undefined,
  look?: { size?: "low"; rounded?: boolean },
) {
  const visits = (plan?.items ?? []).filter(isVisit).filter((v) => v.entry.status !== "skipped");
  return usePicture({
    target: { tripId: ctx.tripId, of: "day", date: ctx.date },
    name: ctx.dayName(ctx.date),
    picture: ctx.day?.picture,
    searches: daySearches(
      visits.flatMap((v) => v.entry.idea?.name ?? []),
      ctx.destination?.name,
      ctx.day?.title,
    ),
    ...look,
  });
}
