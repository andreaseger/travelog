import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { overviewQuery, useOverview, type Overview } from "../../../data/trip.ts";
import { dayContext, tripToday } from "../../../features/day/context.ts";
import { Days } from "../../../features/days/Days.tsx";
import { dayLink } from "../../../features/stop/links.ts";
import { isPhoneNow, useIsPhone } from "../../../lib/useMediaQuery.ts";
import { useMinute } from "../../../lib/useMinute.ts";

/** The date asked for, if the Trip has it; else today, or its first or last day. */
const dayOf = (overview: Overview, date: string | undefined) =>
  date && overview.days.some((d) => d.date === date) ? date : tripToday(overview);

/** Days on the phone, on today unless `?date=`. Bigger screens open that day in its Stop. */
export const Route = createFileRoute("/trips/$tripId/days/")({
  validateSearch: z.object({ date: z.iso.date().optional().catch(undefined) }),
  beforeLoad: async ({ context, params, search }) => {
    if (isPhoneNow()) return;
    const overview = await context.queryClient.ensureQueryData(overviewQuery(params.tripId));
    throw redirect({ ...dayLink(params.tripId, overview, dayOf(overview, search.date)), replace: true });
  },
  component: Page,
});

function Page() {
  useMinute();
  const { tripId } = Route.useParams();
  const { date } = Route.useSearch();
  const overview = useOverview(tripId).data;
  const isPhone = useIsPhone();
  if (!overview) return null;
  const day = dayOf(overview, date);
  // The window was made bigger, or a foldable opened.
  if (!isPhone) return <Navigate {...dayLink(tripId, overview, day)} replace />;
  return <Days ctx={dayContext(tripId, day, overview)} />;
}
