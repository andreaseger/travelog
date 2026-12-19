import { createFileRoute } from "@tanstack/react-router";
import { LegPage } from "../../../features/route/LegPage.tsx";

export const Route = createFileRoute("/trips/$tripId/legs/$legId")({
  component: Page,
});

function Page() {
  const { tripId, legId } = Route.useParams();
  return <LegPage tripId={tripId} legId={legId} />;
}
