import { Icon } from "./Icon.tsx";
import styles from "./SyncPill.module.css";

export type SyncState =
  | { kind: "synced"; at: string }
  | { kind: "syncing"; count: number }
  | { kind: "offline"; waiting: number; at?: string }
  | { kind: "failed"; onRetry: () => void }
  | { kind: "signedOut"; count: number; onSignIn: () => void };

/**
 * The top bar's sync status: synced with a time, syncing, offline with waiting edits, failed with
 * Retry, or waiting for the user to sign in again.
 */
export function SyncPill({ state }: { state: SyncState }) {
  switch (state.kind) {
    case "synced":
      return (
        <output className={`${styles.pill} ${styles.synced}`}>
          <span className={styles.dot} aria-hidden="true" />
          <span>
            Synced <span className={styles.mono}>{state.at}</span>
          </span>
        </output>
      );
    case "syncing":
      return (
        <output className={`${styles.pill} ${styles.syncing}`}>
          <Icon name="sync" size={16} className={styles.spin} />
          <span>Syncing {state.count}…</span>
        </output>
      );
    case "offline":
      return (
        <output className={`${styles.pill} ${styles.offline}`}>
          <Icon name="cloud_off" size={16} />
          <span>
            Offline
            {state.waiting > 0 ? ` · ${state.waiting} waiting` : state.at ? ` · ${state.at}` : ""}
          </span>
        </output>
      );
    case "signedOut":
      return (
        <button type="button" className={`${styles.pill} ${styles.signIn}`} onClick={state.onSignIn}>
          <Icon name="login" size={16} />
          <span>
            Sign in again to send {state.count} {state.count === 1 ? "change" : "changes"}
          </span>
        </button>
      );
    case "failed":
      return (
        <button type="button" className={`${styles.pill} ${styles.failed}`} onClick={state.onRetry}>
          <Icon name="error" size={16} />
          <span>Sync failed · Retry</span>
        </button>
      );
  }
}
