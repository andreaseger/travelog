import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery } from "../../../data/trip.ts";
import { stopOn, todayIso } from "../../../features/TripFrame.tsx";

/** The Board opens on the current Stop's Destination: today's Stop, else the first one. */
export const Route = createFileRoute("/trips/$tripId/board/")({
  loader: async ({ context, params }) => {
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    const stop = stopOn(overview, todayIso(overview)) ?? overview.stops[0];
    if (stop)
      throw redirect({
        to: "/trips/$tripId/board/$destinationId",
        params: { ...params, destinationId: stop.destinationId },
        replace: true,
      });
    throw redirect({ to: "/trips/$tripId/route", params, replace: true });
  },
});
