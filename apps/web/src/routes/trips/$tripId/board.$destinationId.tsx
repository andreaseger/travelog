import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery } from "../../../data/trip.ts";
import { destinationLink } from "../../../features/stop/links.ts";

/** An address from before the Stop view: the Destination's Stop, or its own page without one. */
export const Route = createFileRoute("/trips/$tripId/board/$destinationId")({
  beforeLoad: async ({ context, params }) => {
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    throw redirect({ ...destinationLink(params.tripId, overview, params.destinationId), replace: true });
  },
});
