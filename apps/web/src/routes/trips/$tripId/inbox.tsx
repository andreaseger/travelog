import { createFileRoute } from "@tanstack/react-router";
import { inboxQuery } from "../../../data/board.ts";
import { InboxPage } from "../../../features/board/InboxPage.tsx";

export const Route = createFileRoute("/trips/$tripId/inbox")({
  loader: ({ context, params }) => void context.queryClient.prefetchQuery(inboxQuery(params.tripId)),
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  return <InboxPage tripId={tripId} />;
}
