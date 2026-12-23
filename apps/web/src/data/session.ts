import { authClient, sessionQuery } from "../lib/auth.ts";
import { forgetFiles } from "./documentFiles.ts";
import { forgetLook } from "./look.ts";
import { resendAfterSignIn } from "./offline.ts";
import { forgetLastTrip } from "./prefetch.ts";
import { clearOfflineCopy, queryClient } from "./queryClient.ts";

// Signing in and out, as far as this device's copy is concerned.
//
// Signing out leaves nothing of the account on this device: not the offline copy in IndexedDB,
// not the Documents kept here, not the caches in memory, not the last Trip opened. Other open tabs of the app are told, so
// they forget too (they would otherwise save their copy again).
//
// Signing in again sends the writes the server refused because the session had ended. Other
// tabs are told, so the writes they hold go too.

const channel =
  typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("travelog-session");

async function forgetDevice() {
  forgetLastTrip();
  forgetLook();
  await forgetFiles();
  await clearOfflineCopy();
}

/** Call once at start-up: follows signing in and out, in this tab and the others. */
export function watchSession() {
  channel?.addEventListener("message", (event) => {
    if (event.data === "signed-out") void forgetDevice().then(() => window.location.assign("/login"));
    if (event.data === "signed-in") void queryClient.refetchQueries({ queryKey: sessionQuery.queryKey });
  });
  let signedIn = false;
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (event.query.queryKey[0] !== sessionQuery.queryKey[0]) return;
    const now = !!event.query.state.data;
    if (now) resendAfterSignIn();
    // Only on the change, so tabs don't keep telling each other.
    if (now && !signedIn) channel?.postMessage("signed-in");
    signedIn = now;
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
