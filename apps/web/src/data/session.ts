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
// A session can also end by itself. When someone else signs in then, the copy goes too, before
// anything of it is sent or saved as theirs.
//
// Signing in again sends the writes the server refused because the session had ended. Other
// tabs are told, so the writes they hold go too.

const channel =
  typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("travelog-session");

/** Whose copy this device has. */
const USER = "travelog:user";

/** Notes who is signed in; whether the copy here is another person's. */
function isSomeoneElse(userId: string): boolean {
  try {
    const before = localStorage.getItem(USER);
    localStorage.setItem(USER, userId);
    return before !== null && before !== userId;
  } catch {
    // Storage blocked: then there is no copy that outlives the page either.
    return false;
  }
}

async function forgetDevice() {
  try {
    localStorage.removeItem(USER);
  } catch {
    // Storage blocked: nothing was noted.
  }
  forgetLastTrip();
  forgetLook();
  await forgetFiles();
  await clearOfflineCopy();
}

/** Call once at start-up: follows signing in and out, in this tab and the others. */
export function watchSession() {
  channel?.addEventListener("message", (event) => {
    if (event.data === "signed-out") void forgetDevice().then(() => window.location.assign("/login"));
    if (event.data === "someone-else") void forgetDevice().then(() => window.location.reload());
    if (event.data === "signed-in") void queryClient.refetchQueries({ queryKey: sessionQuery.queryKey });
  });
  let signedIn = false;
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (event.query.queryKey[0] !== sessionQuery.queryKey[0]) return;
    const session = event.query.state.data as { user: { id: string } } | null | undefined;
    const now = !!session;
    if (session && isSomeoneElse(session.user.id)) {
      channel?.postMessage("someone-else");
      void forgetDevice().then(() => window.location.reload());
      return;
    }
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
