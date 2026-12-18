import type { FetchStatus } from "@tanstack/react-query";
import { EmptyState } from "../../components/index.ts";
import { isNetworkError, useIsOnline } from "../../data/connectivity.ts";
import type { DayContext } from "./context.ts";
import styles from "./day.module.css";

/**
 * What a day shows while its Day Plan isn't there: loading, a date outside the Trip, or (offline)
 * a day whose plan was never loaded on this device, so the offline copy doesn't have it.
 */
export function DayMissing({
  ctx,
  query,
}: {
  ctx: DayContext;
  query: { isError: boolean; error: unknown; fetchStatus: FetchStatus };
}) {
  const online = useIsOnline();
  if (!ctx.day) return <EmptyState icon="event_busy" title="This day is not part of the Trip" />;
  if (!online || query.fetchStatus === "paused" || (query.isError && isNetworkError(query.error)))
    return (
      <EmptyState icon="cloud_off" title="This day wasn't saved for offline use">
        It loads when you're back online.
      </EmptyState>
    );
  if (query.isError)
    return (
      <EmptyState icon="error" title="This day didn't load">
        Reload the page to try again.
      </EmptyState>
    );
  return <p className={styles.loading}>Loading the day…</p>;
}
