import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { destinationQuery, ideasQuery } from "../../../data/board.ts";
import { stopQuery } from "../../../data/route.ts";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { daysLink } from "../../../features/stop/links.ts";
import { MissingStop, StopPage } from "../../../features/stop/StopPage.tsx";
import { isPhoneNow, useIsPhone } from "../../../lib/useMediaQuery.ts";

type StopSearch = {
  /** The day shown, `YYYY-MM-DD`; without it all of the Stop. */
  day?: string;
  /** The Idea whose details it opens with. */
  idea?: string;
  /** The Stay whose details are open, or "new" for the form that adds one. */
  stay?: string;
};

/** The Stop view: a Stop's Ideas, days, Stays and notes, or one of its days. The phone has those in Days. */
export const Route = createFileRoute("/trips/$tripId/stops/$stopId")({
  validateSearch: (search: Record<string, unknown>): StopSearch => ({
    ...(typeof search.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.day) && { day: search.day }),
    ...(typeof search.idea === "string" && { idea: search.idea }),
    ...(typeof search.stay === "string" && search.stay && { stay: search.stay }),
  }),
  beforeLoad: ({ params, search }) => {
    if (search.day && isPhoneNow()) throw redirect({ ...daysLink(params.tripId, search.day), replace: true });
  },
  loader: ({ context: { queryClient }, params: { tripId, stopId } }) => {
    // Start both requests; the page shows its own loading and error states.
    const overview = queryClient.getQueryData(overviewQuery(tripId).queryKey);
    const stop = overview?.stops.find((s) => s.id === stopId);
    if (!stop) return;
    void queryClient.prefetchQuery(destinationQuery(tripId, stop.destinationId));
    void queryClient.prefetchQuery(ideasQuery(tripId));
    void queryClient.prefetchQuery(stopQuery(tripId, stopId));
  },
  component: Page,
});

function Page() {
  const { tripId, stopId } = Route.useParams();
  const { day, idea, stay } = Route.useSearch();
  const overview = useOverview(tripId).data;
  const isPhone = useIsPhone();
  if (isPhone && day) return <Navigate {...daysLink(tripId, day)} replace />;
  if (!overview) return null;
  const stop = overview.stops.find((s) => s.id === stopId);
  if (!stop) return <MissingStop tripId={tripId} />;
  // A day the Stop no longer has (its dates changed) falls back to all of it. A fresh page (filters,
  // selection) for each Stop, but the same one from day to day.
  const own = day && stop.arriveDate <= day && day <= stop.departDate ? day : undefined;
  return (
    <StopPage
      key={stopId}
      tripId={tripId}
      overview={overview}
      stop={stop}
      day={own}
      idea={idea}
      stay={stay}
    />
  );
}
