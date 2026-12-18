import { createFileRoute } from "@tanstack/react-router";
import { RouteView, validateRouteSearch, type RouteSearch } from "../../../features/route/RouteView.tsx";

export const Route = createFileRoute("/trips/$tripId/route")({
  validateSearch: validateRouteSearch,
  component: Page,
});

function Page() {
  const { tripId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <RouteView
      tripId={tripId}
      search={search}
      setSearch={(next: RouteSearch) => void navigate({ search: next })}
    />
  );
}
