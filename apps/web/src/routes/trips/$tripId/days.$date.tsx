import { createFileRoute } from "@tanstack/react-router";
import { useDayContext } from "../../../features/day/context.ts";
import { DesktopDay } from "../../../features/day/DesktopDay.tsx";
import { PhoneDay } from "../../../features/day/PhoneDay.tsx";
import { useIsPhone } from "../../../lib/useMediaQuery.ts";

/** One Day Plan: the planning view on bigger screens, shown like Today on a phone. */
export const Route = createFileRoute("/trips/$tripId/days/$date")({
  component: Page,
});

function Page() {
  const { tripId, date } = Route.useParams();
  const ctx = useDayContext(tripId, date);
  const isPhone = useIsPhone();
  if (!ctx) return null;
  return isPhone ? <PhoneDay ctx={ctx} /> : <DesktopDay ctx={ctx} />;
}
