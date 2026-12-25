import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { daysLink } from "../../../features/stop/links.ts";

/** An address from before Days: the map of a day, today unless `?date=`. */
export const Route = createFileRoute("/trips/$tripId/map")({
  validateSearch: z.object({ date: z.iso.date().optional() }),
  beforeLoad: ({ params, search }) => {
    throw redirect({ ...daysLink(params.tripId, search.date), replace: true });
  },
});
