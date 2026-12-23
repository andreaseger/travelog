import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery } from "../../../data/trip.ts";
import { stopLink } from "../../../features/stop/links.ts";
import { stopOn, todayIso } from "../../../features/TripFrame.tsx";

/** An address from before the Stop view: the Stop under way, else the first one. */
export const Route = createFileRoute("/trips/$tripId/board/")({
  beforeLoad: async ({ context, params }) => {
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    const stop = stopOn(overview, todayIso(overview)) ?? overview.stops[0];
    if (!stop) throw redirect({ to: "/trips/$tripId/route", params, replace: true });
    throw redirect({ ...stopLink(params.tripId, overview, stop.id), replace: true });
  },
});
