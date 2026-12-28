import { createFileRoute } from "@tanstack/react-router";
import { AllIdeasPage, validateIdeasSearch } from "../features/ideas/AllIdeasPage.tsx";
import { requireSession } from "../lib/auth.ts";

export const Route = createFileRoute("/ideas")({
  validateSearch: validateIdeasSearch,
  beforeLoad: requireSession,
  component: Page,
});

function Page() {
  const navigate = Route.useNavigate();
  return (
    <AllIdeasPage
      search={Route.useSearch()}
      setSearch={(search) => void navigate({ search, replace: true })}
    />
  );
}
