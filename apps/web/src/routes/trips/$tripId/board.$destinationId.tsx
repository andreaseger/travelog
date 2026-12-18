import { createFileRoute } from "@tanstack/react-router";
import { destinationQuery, ideasQuery } from "../../../data/board.ts";
import { BoardPage } from "../../../features/board/BoardPage.tsx";

/** A Destination's idea board: Ideas, map and detail on the desktop; list and sheets on the phone. */
export const Route = createFileRoute("/trips/$tripId/board/$destinationId")({
  loader: ({ context, params }) => {
    // Start both requests; the page shows its own loading and error states.
    void context.queryClient.prefetchQuery(destinationQuery(params.tripId, params.destinationId));
    void context.queryClient.prefetchQuery(ideasQuery(params.tripId, params.destinationId));
  },
  component: Page,
});

function Page() {
  const { tripId, destinationId } = Route.useParams();
  // A fresh board (filters, selection) for each Destination.
  return <BoardPage key={destinationId} tripId={tripId} destinationId={destinationId} />;
}
