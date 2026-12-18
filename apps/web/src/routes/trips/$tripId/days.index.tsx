import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery } from "../../../data/trip.ts";
import { tripToday } from "../../../features/day/context.ts";

/** The Day Plans open on today while the Trip is under way, else on its first (or last) day. */
export const Route = createFileRoute("/trips/$tripId/days/")({
  beforeLoad: async ({ context, params }) => {
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    throw redirect({ to: "/trips/$tripId/days/$date", params: { ...params, date: tripToday(overview) } });
  },
});
