import { createFileRoute } from "@tanstack/react-router";
import { destinationQuery, ideasQuery } from "../../../data/board.ts";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { MissingStop, StopPage } from "../../../features/stop/StopPage.tsx";
import { destinationOf } from "../../../features/TripFrame.tsx";

type StopSearch = {
  /** The day shown, `YYYY-MM-DD`; without it all of the Stop. */
  day?: string;
};

/** The Stop view: a Stop's Ideas, days, Stays and notes, or one of its days. */
export const Route = createFileRoute("/trips/$tripId/stops/$stopId")({
  validateSearch: (search: Record<string, unknown>): StopSearch =>
    typeof search.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.day) ? { day: search.day } : {},
  loader: ({ context: { queryClient }, params: { tripId, stopId } }) => {
    // Start both requests; the page shows its own loading and error states.
    const overview = queryClient.getQueryData(overviewQuery(tripId).queryKey);
    const stop = overview?.stops.find((s) => s.id === stopId);
    if (!stop) return;
    void queryClient.prefetchQuery(destinationQuery(tripId, stop.destinationId));
    void queryClient.prefetchQuery(ideasQuery(tripId, stop.destinationId));
  },
  component: Page,
});

function Page() {
  const { tripId, stopId } = Route.useParams();
  const { day } = Route.useSearch();
  const overview = useOverview(tripId).data;
  if (!overview) return null;
  const stop = overview.stops.find((s) => s.id === stopId);
  const destination = stop && destinationOf(overview, stop.destinationId);
  if (!destination) return <MissingStop tripId={tripId} />;
  // A day the Stop no longer has (its dates changed) falls back to all of it. A fresh page (filters,
  // selection) for each Stop, but the same one from day to day.
  const own = day && stop.arriveDate <= day && day <= stop.departDate ? day : undefined;
  return (
    <StopPage
      key={stopId}
      tripId={tripId}
      overview={overview}
      destination={destination}
      stop={stop}
      day={own}
    />
  );
}
