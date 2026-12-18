import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "../../../features/settings/SettingsPage.tsx";

export const Route = createFileRoute("/trips/$tripId/settings")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return <SettingsPage tripId={tripId} />;
}
