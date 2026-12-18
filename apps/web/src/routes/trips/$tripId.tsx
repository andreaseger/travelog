import { Outlet, createFileRoute } from "@tanstack/react-router";
import { overviewQuery } from "../../data/trip.ts";
import { requireSession } from "../../lib/auth.ts";

/** Every Trip page: signed in, overview loaded (it is small) before the page renders. */
export const Route = createFileRoute("/trips/$tripId")({
  beforeLoad: requireSession,
  loader: ({ context, params }) => context.queryClient.ensureQueryData(overviewQuery(params.tripId)),
  component: Outlet,
});
