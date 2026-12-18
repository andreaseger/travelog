import { createFileRoute } from "@tanstack/react-router";
import { SharedDayPage } from "../../features/share/SharePages.tsx";

/** One Day Plan behind a Share link, read-only. */
export const Route = createFileRoute("/share/$token/days/$date")({
  component: Page,
});

function Page() {
  const { token, date } = Route.useParams();
  return <SharedDayPage token={token} date={date} />;
}
