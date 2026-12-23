import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { dayContext } from "../../../features/day/context.ts";
import { HomeDay } from "../../../features/day/HomeDay.tsx";
import { PhoneDay } from "../../../features/day/PhoneDay.tsx";
import { dayLink } from "../../../features/stop/links.ts";
import { stopOn } from "../../../features/TripFrame.tsx";
import { useIsPhone } from "../../../lib/useMediaQuery.ts";

/** A day outside every Stop (at Home, or a gap in the route). Any other day opens in its Stop. */
export const Route = createFileRoute("/trips/$tripId/days/$date")({
  beforeLoad: async ({ context, params }) => {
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
  if (!overview) return null;
  const ctx = dayContext(tripId, date, overview);
  return isPhone ? <PhoneDay ctx={ctx} /> : <HomeDay ctx={ctx} />;
}
