import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Button, EmptyState } from "../components/index.ts";
import { useCreateInboxItem } from "../data/board.ts";
import { lastTripId } from "../data/prefetch.ts";
import { overviewQuery, tripsQuery } from "../data/trip.ts";
import { TripFrame, stopOn, todayIso } from "../features/TripFrame.tsx";
import { sharedItem, type Shared, type SharedItem } from "../features/share.ts";
import { requireSession } from "../lib/auth.ts";

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/**
 * Where the installed app's share target lands (see the manifest in vite.config.ts): saves what
 * was shared to the Inbox of the Trip opened last, with today's Destination as the hint. Offline
 * the item is queued and sent later.
 */
export const Route = createFileRoute("/share-target")({
  validateSearch: (search: Record<string, unknown>): Shared => ({
    title: text(search.title),
    text: text(search.text),
    url: text(search.url),
  }),
  beforeLoad: requireSession,
  component: SharePage,
});

function SharePage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [shared] = useState(() => sharedItem(search));
  const remembered = lastTripId();
  const trips = useQuery({ ...tripsQuery, enabled: !remembered });
  const tripId = remembered ?? trips.data?.[0]?.id;
  const overview = useQuery({ ...overviewQuery(tripId ?? ""), enabled: !!tripId });
  const create = useCreateInboxItem(tripId ?? "");
  const [saved, setSaved] = useState<SharedItem | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // Waits for the overview (cached, or failing fast offline) to pick the Destination hint.
    if (started.current || !shared || !tripId || overview.isPending) return;
    started.current = true;
    const current = overview.data && stopOn(overview.data, todayIso(overview.data));
    create.mutate({ id: crypto.randomUUID(), destinationHintId: current?.destinationId ?? null, ...shared });
    setSaved(shared);
    // Reloading this page must not save it twice.
    void navigate({ to: "/share-target", search: {}, replace: true });
  }, [shared, tripId, overview.isPending, overview.data, create, navigate]);

  if (!tripId) {
    const loading = !remembered && trips.isPending;
    return (
      <main>
        <EmptyState icon="inbox" title={loading ? "Saving to the Inbox…" : "No Trip to save into"}>
          {loading ? null : "Open a Trip once, then share to Travelog again."}
        </EmptyState>
      </main>
    );
  }

  const body = !shared ? (
    <EmptyState icon="inbox" title="Nothing to save">
      The share had no link or text.
    </EmptyState>
  ) : (
    <EmptyState
      icon="inbox"
      title={saved ? "Saved to the Inbox" : "Saving to the Inbox…"}
      actions={
        <Button
          variant="primary"
          icon="inbox"
          onClick={() => void navigate({ to: "/trips/$tripId/inbox", params: { tripId } })}
        >
          Open Inbox
        </Button>
      }
    >
      {shared.title ?? shared.text ?? shared.url}
    </EmptyState>
  );
  return (
    <TripFrame
      tripId={tripId}
      view="board"
      crumbs={[{ label: "Inbox", href: `/trips/${tripId}/inbox` }]}
      list={body}
      phone={{ tab: "inbox", title: "Inbox" }}
    />
  );
}
