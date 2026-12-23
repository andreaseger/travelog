import type { AppRelease, AppReleases } from "../integrations/types.ts";

const KEEP_MS = 60 * 60_000;
/** After a failure, sooner; but not with every request. */
const RETRY_MS = 5 * 60_000;

/** The newest Android app, asked for once an hour at most. Null when GitHub doesn't say. */
export type AppUpdate = {
  newest(): Promise<AppRelease | null>;
  download(release: AppRelease): Promise<ReadableStream<Uint8Array>>;
};

export function createAppUpdate(releases: AppReleases, now: () => number = Date.now): AppUpdate {
  let known: AppRelease | null = null;
  let askAgainAt = 0;
  let asking: Promise<void> | null = null;

  async function ask() {
    try {
      known = await releases.newest();
      askAgainAt = now() + KEEP_MS;
    } catch (err) {
      // Not the app's problem: it goes on without a notice, or with the one it had.
      console.warn(`Can't look up the newest Android app: ${(err as Error).message}`);
      askAgainAt = now() + RETRY_MS;
    }
  }

  return {
    async newest() {
      if (now() >= askAgainAt) {
        asking ??= ask().finally(() => (asking = null));
        await asking;
      }
      return known;
    },
    download: (release) => releases.download(release),
  };
}
