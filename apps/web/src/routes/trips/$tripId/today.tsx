import { createFileRoute, redirect } from "@tanstack/react-router";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { dayContext, tripToday } from "../../../features/day/context.ts";
import { PhoneDay } from "../../../features/day/PhoneDay.tsx";
import { dayLink } from "../../../features/stop/links.ts";
import { useMinute } from "../../../lib/useMinute.ts";

const isPhone = () => window.matchMedia("(max-width: 599.98px)").matches;

/** Today on the phone; bigger screens open today in its Stop. */
export const Route = createFileRoute("/trips/$tripId/today")({
  beforeLoad: async ({ context, params }) => {
    if (isPhone()) return;
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    throw redirect(dayLink(params.tripId, overview, tripToday(overview)));
  },
  component: Page,
});

function Page() {
  useMinute();
  const { tripId } = Route.useParams();
  const overview = useOverview(tripId).data;
  if (!overview) return null;
  return <PhoneDay ctx={dayContext(tripId, tripToday(overview), overview)} />;
}
