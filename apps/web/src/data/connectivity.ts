import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

// Whether the server can be reached, as TanStack Query's onlineManager sees it. The browser's
// online flag alone is not enough on a trip: hotel Wi-Fi behind a login page, or a train in a
// tunnel, says "online" while every request fails. So a request that gets no answer also counts
// as offline, until a health check (or any later answer) gets through again.

const PROBE_MS = 15_000;

let serverReachable = true;
let probe: ReturnType<typeof setInterval> | undefined;

const subscribeOnline = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

/** Whether the server can be reached right now, re-rendering when that changes. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnline);
}

/** A fetch that got no answer at all: no network, or the server or the way to it is down. */
export function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

/** The HTTP status of a failed API call (see `ok()` in trip.ts), if there was an answer. */
export function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

function update() {
  onlineManager.setOnline(navigator.onLine && serverReachable);
  const probing = navigator.onLine && !serverReachable;
  if (probing && !probe) {
    probe = setInterval(() => {
      fetch("/api/health", { cache: "no-store" }).then((res) => res.ok && noteAnswer(), noteNoAnswer);
    }, PROBE_MS);
  }
  if (!probing && probe) {
    clearInterval(probe);
    probe = undefined;
  }
}

/** A request got an answer (any status): the server is there. */
export function noteAnswer() {
  if (serverReachable) return;
  serverReachable = true;
  update();
}

/** A request got no answer: treat the app as offline until the server answers again. */
export function noteNoAnswer() {
  if (!serverReachable) return;
  serverReachable = false;
  update();
}

/** Feeds the result of any query or mutation into the reachability state. */
export function noteResult(error?: unknown) {
  if (error === undefined || statusOf(error) !== undefined) noteAnswer();
  else if (isNetworkError(error)) noteNoAnswer();
}

/**
 * Call once at start-up. TanStack Query otherwise assumes it is online until the first
 * `offline` event, so a reload without a network would wait for requests that can't succeed.
 */
export function watchConnectivity() {
  onlineManager.setEventListener(() => {
    const onChange = () => {
      // Back on a network: assume the server is there too; the next request tells otherwise.
      if (navigator.onLine) serverReachable = true;
      update();
    };
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    update();
    return () => {
      window.removeEventListener("online", onChange);
      window.removeEventListener("offline", onChange);
    };
  });
}
