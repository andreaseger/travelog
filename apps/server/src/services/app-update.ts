import { type AppRelease, type AppReleases, IntegrationError } from "../integrations/types.ts";

const KEEP_MS = 60 * 60_000;
/** After a failure, sooner; but not with every request. */
const RETRY_MS = 5 * 60_000;
/** For a download from the web app: a release may have come out since its page was opened. */
const KEEP_FOR_DOWNLOAD_MS = 60_000;

/** The newest Android app, kept for an hour; after a failure GitHub is left alone for five minutes. */
export type AppUpdate = {
  /**
   * Null when there is none. Fails when GitHub doesn't say and nothing is known from before. To
   * download, pass the version that was shown: it looks again after a minute, and never answers with an older app.
   */
  newest(shown?: string): Promise<AppRelease | null>;
  download(release: AppRelease): Promise<ReadableStream<Uint8Array>>;
};

export function createAppUpdate(releases: AppReleases, now: () => number = Date.now): AppUpdate {
  let known: AppRelease | null = null;
  let failed = false;
  let askAgainAt = 0;
  let askedAt = 0;
  let asking: Promise<void> | null = null;

  async function ask() {
    try {
      known = await releases.newest();
      failed = false;
      askedAt = now();
      askAgainAt = askedAt + KEEP_MS;
    } catch (err) {
      console.warn(`Can't look up the newest Android app: ${(err as Error).message}`);
      failed = true;
      // The token has expired or been taken back: the APK can't be had either.
      if (err instanceof IntegrationError && [401, 403].includes(err.upstreamStatus ?? 0)) known = null;
      askAgainAt = now() + RETRY_MS;
    }
  }

  return {
    async newest(shown) {
      const tooOld = () => !!shown && !!known && isNewer(shown, known.version);
      const outdated = !!shown && !failed && (tooOld() || now() >= askedAt + KEEP_FOR_DOWNLOAD_MS);
      if (outdated || now() >= askAgainAt) {
        asking ??= ask().finally(() => (asking = null));
        await asking;
      }
      // Not "none": the phone would throw away an update it has downloaded.
      if (failed && !known) throw new IntegrationError("The newest app can't be looked up right now", 503);
      if (tooOld()) throw new IntegrationError(`Version ${shown} can't be found right now`, 503);
      return known;
    },
    async download(release) {
      try {
        return await releases.download(release);
      } catch (err) {
        // Deleted, or put up again: look for it next time.
        if (err instanceof IntegrationError && err.upstreamStatus === 404) askAgainAt = 0;
        throw err;
      }
    },
  };
}

/** 2026.12.10 comes after 2026.12.9. */
const isNewer = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true }) > 0;
