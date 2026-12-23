import { useEffect, useState } from "react";
import { Icon } from "./Icon.tsx";
import { MarkShape } from "./StatusMark.tsx";
import styles from "./SyncMark.module.css";

export type SyncState =
  | { kind: "synced"; at: string }
  | { kind: "syncing"; count: number }
  | { kind: "offline"; waiting: number; at?: string }
  | { kind: "failed"; count: number; onReview: () => void }
  | { kind: "signedOut"; count: number; onSignIn: () => void };

const changes = (count: number) => `${count} ${count === 1 ? "change" : "changes"}`;

/** A save that takes longer than this is waiting, and says so. */
const SLOW = 4000;

/**
 * The sync state, always in the same place at the top right. The normal case is silent: a muted
 * cloud with the time in its tooltip, and an icon while saving. What needs you gets words.
 */
export function SyncMark({ state }: { state: SyncState }) {
  const saving = state.kind === "syncing";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => setSlow(true), SLOW);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [saving]);

  switch (state.kind) {
    case "synced":
      return <Quiet icon="cloud_done" name={`Synced ${state.at}`} />;
    case "syncing":
      if (!slow) return <Quiet icon="cloud_sync" name={`Saving ${changes(state.count)}`} />;
      return (
        <output className={styles.sync}>
          <Icon name="cloud_upload" />
          <span>{state.count} waiting</span>
        </output>
      );
    case "offline":
      return (
        <output className={styles.sync}>
          <Icon name="cloud_off" />
          <span>
            Offline
            {state.waiting > 0 ? ` · ${state.waiting} waiting` : state.at ? ` · synced ${state.at}` : ""}
          </span>
        </output>
      );
    case "signedOut":
      return (
        <button type="button" className={styles.sync} onClick={state.onSignIn}>
          <Icon name="cloud_off" />
          <span>Sign in again to send {changes(state.count)}</span>
        </button>
      );
    case "failed":
      return (
        <button type="button" className={`${styles.sync} ${styles.problem}`} onClick={state.onReview}>
          <MarkShape status="conflict" />
          <span>{changes(state.count)} not saved</span>
        </button>
      );
  }
}

function Quiet({ icon, name }: { icon: string; name: string }) {
  return (
    <output className={`${styles.sync} ${styles.quiet}`} data-tip={name}>
      <Icon name={icon} />
      <span className={styles.said}>{name}</span>
    </output>
  );
}
