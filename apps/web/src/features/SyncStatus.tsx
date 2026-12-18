import { useLocation, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Dialog, ListRow, SyncPill, useToast, type SyncState } from "../components/index.ts";
import { useIsOnline } from "../data/connectivity.ts";
import { discardWrite, retryWrite, useQueuedWrites, type FailedWrite } from "../data/offline.ts";
import { syncPillState } from "../data/syncState.ts";
import { useOverview } from "../data/trip.ts";

/**
 * The Trip's sync state: online or not (see data/connectivity.ts), the queued writes, and when
 * the Trip overview was last loaded from the server. `onReview` opens the list of failed writes.
 */
export function useSyncState(
  tripId: string,
  onReview: () => void,
): { state: SyncState; failed: FailedWrite[] } {
  const online = useIsOnline();
  const { waiting, signedOut, failed } = useQueuedWrites();
  const { dataUpdatedAt } = useOverview(tripId);
  const navigate = useNavigate();
  const href = useLocation({ select: (l) => l.href });
  // Only tells today's sync time ("08:12") from an earlier day's ("17 Dec").
  const [now] = useState(() => new Date());
  const state = syncPillState(
    { online, waiting, signedOut, failed: failed.length, lastSynced: dataUpdatedAt || undefined, now },
    onReview,
    () => void navigate({ to: "/login", search: { redirect: href } }),
  );
  return { state, failed };
}

const reason = (write: FailedWrite) =>
  write.status === undefined
    ? "The server could not be reached"
    : write.retryable
      ? `Server error (${write.status})`
      : `Refused by the server (${write.status}): it may have changed elsewhere`;

/** The top bar's sync pill; when writes failed, it opens a list to retry or discard them. */
export function SyncStatus({ tripId }: { tripId: string }) {
  const [reviewing, setReviewing] = useState(false);
  const { state, failed } = useSyncState(tripId, () => setReviewing(true));
  const retryable = failed.filter((w) => w.retryable);
  const toast = useToast();
  return (
    <>
      <SyncPill state={state} />
      <Dialog
        open={reviewing && failed.length > 0}
        onClose={() => setReviewing(false)}
        label="Sync"
        title={failed.length === 1 ? "A change was not saved" : `${failed.length} changes were not saved`}
        actions={
          <>
            <Button onClick={() => setReviewing(false)}>Close</Button>
            {retryable.length > 0 && (
              <Button
                variant="primary"
                icon="sync"
                onClick={() => {
                  for (const write of retryable) {
                    const dropped = retryWrite(write.id)?.dropped;
                    if (dropped)
                      toast.show({ message: `Not sent: ${dropped}. A newer one replaced it.`, icon: "info" });
                  }
                }}
              >
                Retry
              </Button>
            )}
          </>
        }
      >
        {failed.map((write) => (
          <ListRow
            key={write.id}
            title={write.description}
            meta={reason(write)}
            trailing={
              <Button variant="danger" icon="delete" onClick={() => discardWrite(write.id)}>
                Discard
              </Button>
            }
          />
        ))}
      </Dialog>
    </>
  );
}
