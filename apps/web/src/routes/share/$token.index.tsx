import { createFileRoute } from "@tanstack/react-router";
import { SharedTripPage } from "../../features/share/SharePages.tsx";

/** The read-only view behind a Share link: no sign-in, the token in the URL is the key. */
export const Route = createFileRoute("/share/$token/")({
  component: Page,
});

function Page() {
  const { token } = Route.useParams();
  return <SharedTripPage token={token} />;
}
