import { createFileRoute } from "@tanstack/react-router";
import { TripSettingsPage } from "../../../features/settings/TripSettingsPage.tsx";

export const Route = createFileRoute("/trips/$tripId/settings")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return <TripSettingsPage tripId={tripId} />;
}
