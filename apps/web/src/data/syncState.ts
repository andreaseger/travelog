import type { SyncState } from "../components/SyncPill.tsx";

export type SyncInputs = {
  online: boolean;
  /** Queued writes not yet confirmed by the server. */
  waiting: number;
  /** Queued writes the server refused or that kept failing. */
  failed: number;
  /** When the Trip was last loaded from the server (ms), if ever. */
  lastSynced: number | undefined;
  now: Date;
};

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "08:12" today, "17 Dec" before today; empty when never synced. */
export function syncedAt(at: number | undefined, now: Date): string {
  if (!at) return "";
  const then = new Date(at);
  const sameDay =
    then.getFullYear() === now.getFullYear() &&
    then.getMonth() === now.getMonth() &&
    then.getDate() === now.getDate();
  return sameDay
    ? `${pad(then.getHours())}:${pad(then.getMinutes())}`
    : `${then.getDate()} ${MONTHS[then.getMonth()]}`;
}

/**
 * What the sync pill shows. Failed writes come first (they need the user), then offline with
 * how many writes wait, then syncing while queued writes go out, else synced with the time.
 */
export function syncPillState(inputs: SyncInputs, onReview: () => void): SyncState {
  const at = syncedAt(inputs.lastSynced, inputs.now);
  if (inputs.failed > 0) return { kind: "failed", onRetry: onReview };
  if (!inputs.online) return { kind: "offline", waiting: inputs.waiting, ...(at && { at }) };
  if (inputs.waiting > 0) return { kind: "syncing", count: inputs.waiting };
  return { kind: "synced", at: at || "now" };
}
