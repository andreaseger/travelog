import { createFileRoute } from "@tanstack/react-router";
import { EmptyState } from "../../../components/EmptyState.tsx";
import { TripFrame } from "../../../features/TripFrame.tsx";

export const Route = createFileRoute("/trips/$tripId/board/$destinationId")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return (
    <TripFrame
      tripId={tripId}
      view="board"
      list={<EmptyState icon="construction" title="Board" />}
      phone={{ tab: "map", title: "Board" }}
    />
  );
}
