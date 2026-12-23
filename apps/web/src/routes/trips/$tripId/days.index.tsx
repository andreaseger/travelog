import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery } from "../../../data/trip.ts";
import { tripToday } from "../../../features/day/context.ts";
import { dayLink } from "../../../features/stop/links.ts";

/** An address from before the Stop view: today while the Trip is under way, else its first (or last) day. */
export const Route = createFileRoute("/trips/$tripId/days/")({
  beforeLoad: async ({ context, params }) => {
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    throw redirect({ ...dayLink(params.tripId, overview, tripToday(overview)), replace: true });
  },
});
