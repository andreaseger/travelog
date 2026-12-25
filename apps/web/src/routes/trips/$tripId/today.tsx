import { createFileRoute, redirect } from "@tanstack/react-router";
import { daysLink } from "../../../features/stop/links.ts";

/** An address from before Days: today. */
export const Route = createFileRoute("/trips/$tripId/today")({
  beforeLoad: ({ params }) => {
    throw redirect({ ...daysLink(params.tripId), replace: true });
  },
});
