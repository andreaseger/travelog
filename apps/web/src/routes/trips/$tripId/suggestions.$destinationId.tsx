import { createFileRoute } from "@tanstack/react-router";
import { useOverview } from "../../../data/trip.ts";
import { EmptyState } from "../../../components/index.ts";
import { SuggestionsPage } from "../../../features/suggestions/SuggestionsPage.tsx";
import { TripFrame } from "../../../features/TripFrame.tsx";

/** Suggested Ideas for a Destination, from Wikivoyage. */
export const Route = createFileRoute("/trips/$tripId/suggestions/$destinationId")({
  /** `page`: the Wikivoyage page picked by hand, when none was clearly the right one. */
  validateSearch: (search: Record<string, unknown>): { page?: string } =>
    typeof search.page === "string" && search.page ? { page: search.page } : {},
  component: Page,
});

function Page() {
  const { tripId, destinationId } = Route.useParams();
  const { page } = Route.useSearch();
  const overview = useOverview(tripId).data;
  if (!overview) return null;
  const destination = overview.destinations.find((d) => d.id === destinationId);
  if (!destination)
    return (
      <TripFrame
        tripId={tripId}
        list={<EmptyState title="This Destination isn't in the Trip">It may have been deleted.</EmptyState>}
        phone={{ tab: "route", title: "Suggested Ideas" }}
      />
    );
  return (
    <SuggestionsPage
      key={destinationId}
      tripId={tripId}
      overview={overview}
      destination={destination}
      page={page}
    />
  );
}
