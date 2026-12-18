import { createFileRoute } from "@tanstack/react-router";
import { EmptyState } from "../../../components/EmptyState.tsx";
import { TripFrame } from "../../../features/TripFrame.tsx";

export const Route = createFileRoute("/trips/$tripId/inbox")({
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return (
    <TripFrame
      tripId={tripId}
      view="board"
      list={<EmptyState icon="construction" title="Inbox" />}
      phone={{ tab: "inbox", title: "Inbox" }}
    />
  );
}
