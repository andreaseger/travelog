import { Outlet, createFileRoute } from "@tanstack/react-router";
import { loadTrip } from "../../data/prefetch.ts";
import { requireSession } from "../../lib/auth.ts";

/**
 * Every Trip page: signed in, overview loaded (it is small) before the page renders. The rest
 * of what the phone needs offline loads in the background.
 */
export const Route = createFileRoute("/trips/$tripId")({
  beforeLoad: requireSession,
  loader: ({ context, params }) => loadTrip(context.queryClient, params.tripId),
  component: Outlet,
});
