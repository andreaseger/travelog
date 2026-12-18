import { createFileRoute } from "@tanstack/react-router";
import { EmptyState } from "../../../components/EmptyState.tsx";
import { TripFrame } from "../../../features/TripFrame.tsx";

export const Route = createFileRoute("/trips/$tripId/route")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return (
    <TripFrame
      tripId={tripId}
      view="route"
      list={<EmptyState icon="construction" title="Route" />}
      phone={{ tab: "route", title: "Route" }}
    />
  );
}
