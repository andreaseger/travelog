import { onlineManager } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { Button, Dialog, ListRow, SyncPill, type SyncState } from "../components/index.ts";
import { discardWrite, retryWrite, useQueuedWrites, type FailedWrite } from "../data/offline.ts";
import { syncPillState } from "../data/syncState.ts";
import { useOverview } from "../data/trip.ts";

const subscribeOnline = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

/**
 * The Trip's sync state: online or not (see data/connectivity.ts), the queued writes, and when
 * the Trip overview was last loaded from the server. `onReview` opens the list of failed writes.
 */
export function useSyncState(
  tripId: string,
  onReview: () => void,
): { state: SyncState; failed: FailedWrite[] } {
  const online = useSyncExternalStore(subscribeOnline, isOnline);
  const { waiting, failed } = useQueuedWrites();
  const { dataUpdatedAt } = useOverview(tripId);
  // Only tells today's sync time ("08:12") from an earlier day's ("17 Dec").
  const [now] = useState(() => new Date());
  const state = syncPillState(
    { online, waiting, failed: failed.length, lastSynced: dataUpdatedAt || undefined, now },
    onReview,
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
                onClick={() => retryable.forEach((w) => retryWrite(w.id))}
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
