import { createFileRoute, redirect } from "@tanstack/react-router";
import { isPhoneNow } from "../../../lib/useMediaQuery.ts";

/** A Trip opens on Days on a phone, else on the Route (decided client-side). */
export const Route = createFileRoute("/trips/$tripId/")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: isPhoneNow() ? "/trips/$tripId/days" : "/trips/$tripId/route", params });
  },
});
