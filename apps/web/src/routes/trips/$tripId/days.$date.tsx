import { createFileRoute } from "@tanstack/react-router";
import { EmptyState } from "../../../components/EmptyState.tsx";
import { TripFrame } from "../../../features/TripFrame.tsx";

export const Route = createFileRoute("/trips/$tripId/days/$date")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return (
    <TripFrame
      tripId={tripId}
      view="days"
      list={<EmptyState icon="construction" title="Day" />}
      phone={{ tab: "today", title: "Day" }}
    />
  );
}
