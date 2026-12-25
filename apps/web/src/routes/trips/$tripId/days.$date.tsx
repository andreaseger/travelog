import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { dayContext } from "../../../features/day/context.ts";
import { HomeDay } from "../../../features/day/HomeDay.tsx";
import { dayLink, daysLink } from "../../../features/stop/links.ts";
import { stopOn } from "../../../features/TripFrame.tsx";
import { isPhoneNow, useIsPhone } from "../../../lib/useMediaQuery.ts";

/** A day outside every Stop (at Home, or a gap in the route). Any other day opens in its Stop; on the phone all open in Days. */
export const Route = createFileRoute("/trips/$tripId/days/$date")({
  beforeLoad: async ({ context, params }) => {
    if (isPhoneNow()) throw redirect({ ...daysLink(params.tripId, params.date), replace: true });
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    if (stopOn(overview, params.date))
      throw redirect({ ...dayLink(params.tripId, overview, params.date), replace: true });
  },
  component: Page,
});

function Page() {
  const { tripId, date } = Route.useParams();
  const overview = useOverview(tripId).data;
  const isPhone = useIsPhone();
  if (isPhone) return <Navigate {...daysLink(tripId, date)} replace />;
  return overview ? <HomeDay ctx={dayContext(tripId, date, overview)} /> : null;
}
