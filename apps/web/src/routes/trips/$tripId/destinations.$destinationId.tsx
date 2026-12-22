import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { destinationLink } from "../../../features/stop/links.ts";
import { MissingStop, StopPage } from "../../../features/stop/StopPage.tsx";
import { destinationOf } from "../../../features/TripFrame.tsx";

/** A Destination without a Stop (a Day Trip, a Stopover): its Ideas and notes. One with a Stop opens that. */
export const Route = createFileRoute("/trips/$tripId/destinations/$destinationId")({
  beforeLoad: async ({ context, params }) => {
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    if (overview.stops.some((s) => s.destinationId === params.destinationId))
      throw redirect({ ...destinationLink(params.tripId, overview, params.destinationId), replace: true });
  },
  component: Page,
});

function Page() {
  const { tripId, destinationId } = Route.useParams();
  const overview = useOverview(tripId).data;
  if (!overview) return null;
  const destination = destinationOf(overview, destinationId);
  if (!destination) return <MissingStop tripId={tripId} />;
  return <StopPage key={destinationId} tripId={tripId} overview={overview} destination={destination} />;
}
