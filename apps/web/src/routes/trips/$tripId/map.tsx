import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { overviewQuery, useOverview } from "../../../data/trip.ts";
import { dayContext, tripToday } from "../../../features/day/context.ts";
import { dayLink } from "../../../features/stop/links.ts";
import { OutNow } from "../../../features/out/OutNow.tsx";
import { useMinute } from "../../../lib/useMinute.ts";

const isPhone = () => window.matchMedia("(max-width: 599.98px)").matches;

/** Out now, the phone's map tab, for a day (today unless `?date=`); bigger screens show the map beside the day in its Stop. */
export const Route = createFileRoute("/trips/$tripId/map")({
  validateSearch: z.object({ date: z.iso.date().optional() }),
  beforeLoad: async ({ context, params, search }) => {
    if (isPhone()) return;
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    throw redirect(dayLink(params.tripId, overview, search.date ?? tripToday(overview)));
  },
  component: Page,
});

function Page() {
  useMinute();
  const { tripId } = Route.useParams();
  const { date } = Route.useSearch();
  const overview = useOverview(tripId).data;
  if (!overview) return null;
  const day = date && overview.days.some((d) => d.date === date) ? date : tripToday(overview);
  return <OutNow key={day} ctx={dayContext(tripId, day, overview)} />;
}
