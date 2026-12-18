import { authClient } from "../lib/auth.ts";
import { forgetLastTrip } from "./prefetch.ts";
import { clearOfflineCopy, queryClient } from "./queryClient.ts";

// Signing out leaves nothing of the account on this device: not the offline copy in IndexedDB,
// not the caches in memory, not the last Trip opened. Other open tabs of the app are told, so
// they forget too (they would otherwise save their copy again).

const channel =
  typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("travelog-session");

async function forgetDevice() {
  forgetLastTrip();
  await clearOfflineCopy();
}

/** Call once at start-up: when another tab signs out, this one forgets too and opens /login. */
export function watchSignOut() {
  channel?.addEventListener("message", (event) => {
    if (event.data === "signed-out") void forgetDevice().then(() => window.location.assign("/login"));
  });
}

/** Writes made on this device that the server doesn't have yet: queued, or failed. */
export function unsentWrites(): number {
  return queryClient
    .getMutationCache()
    .getAll()
    .filter(
      (m) =>
        m.options.scope?.id === "offline" && (m.state.status === "pending" || m.state.status === "error"),
    ).length;
}

/**
 * Signs out on the server, forgets this device's copy and opens /login (a fresh page load, so
 * nothing stays in memory). Offline, the device still forgets everything; only the server's
 * session outlives it.
 */
export async function signOut() {
  await authClient.signOut().catch(() => undefined);
  await forgetDevice();
  channel?.postMessage("signed-out");
  window.location.assign("/login");
}
