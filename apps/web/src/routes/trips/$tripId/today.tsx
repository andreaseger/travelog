import { createFileRoute } from "@tanstack/react-router";
import { EmptyState } from "../../../components/EmptyState.tsx";
import { TripFrame } from "../../../features/TripFrame.tsx";

export const Route = createFileRoute("/trips/$tripId/today")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return (
    <TripFrame
      tripId={tripId}
      view="days"
      list={<EmptyState icon="construction" title="Today" />}
      phone={{ tab: "today", title: "Today" }}
    />
  );
}
