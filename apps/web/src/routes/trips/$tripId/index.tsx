import { createFileRoute, redirect } from "@tanstack/react-router";

/** A Trip opens on Today while it is under way on a phone, else on the Route (decided client-side). */
export const Route = createFileRoute("/trips/$tripId/")({
  beforeLoad: ({ params }) => {
    const phone = window.matchMedia("(max-width: 599.98px)").matches;
    throw redirect({ to: phone ? "/trips/$tripId/today" : "/trips/$tripId/route", params });
  },
});
