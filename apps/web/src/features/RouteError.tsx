import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Button, EmptyState } from "../components/index.ts";
import { isNetworkError, statusOf, useIsOnline } from "../data/connectivity.ts";
import styles from "./RouteError.module.css";

/**
 * What a page shows when it couldn't load: offline, a page that was never opened on this device
 * (so the offline copy doesn't have it), else a short message with Reload. Offline, it loads by
 * itself once the server can be reached again.
 */
export function RouteError({ error }: ErrorComponentProps) {
  const online = useIsOnline();
  const router = useRouter();
  const offline = !online || isNetworkError(error);
  // Only when the connection comes back: a failed retry shows this page again, and must not retry.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) void router.invalidate();
    wasOnline.current = online;
  }, [online, router]);
  useEffect(() => {
    if (!offline) console.error(error);
  }, [offline, error]);

  const status = statusOf(error);
  const allTrips = <Button onClick={() => void router.navigate({ to: "/" })}>All Trips</Button>;
  return (
    <main className={styles.page}>
      <div>
        {offline ? (
          <EmptyState title="This wasn't saved for offline use" actions={allTrips}>
            Open it once you're online, and it's kept on this device.
          </EmptyState>
        ) : status === 404 || status === 403 ? (
          <EmptyState title="This isn't here" actions={allTrips}>
            It may have been deleted, or it isn't shared with you.
          </EmptyState>
        ) : (
          <EmptyState
            title="Something went wrong"
            actions={
              <Button variant="primary" onClick={() => window.location.reload()}>
                Reload
              </Button>
            }
          >
            This page couldn't be shown. Reloading usually fixes it.
          </EmptyState>
        )}
      </div>
    </main>
  );
}

/** An address the app doesn't have. */
export function NotFound() {
  const router = useRouter();
  return (
    <main className={styles.page}>
      <div>
        <EmptyState
          title="This isn't here"
          actions={<Button onClick={() => void router.navigate({ to: "/" })}>All Trips</Button>}
        >
          The address may be wrong or incomplete.
        </EmptyState>
      </div>
    </main>
  );
}
