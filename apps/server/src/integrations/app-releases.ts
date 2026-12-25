import { fetchJson } from "./http.ts";
import { type AppRelease, type AppReleases, IntegrationError } from "./types.ts";

// The Android app's releases on GitHub (.github/workflows/android.yml). The repository may be
// private, so the server asks with a token of its own and passes the APK on; the token goes to GitHub's
// API only.

const REPOSITORY = "https://api.github.com/repos/andreaseger/travelog";
const TAG = /^android-(\d+)\.(\d+)\.(\d+)$/;
const PAGE = 100;
const DOWNLOAD_TIMEOUT_MS = 15_000;

type Release = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: { id: number; name: string; state: string; size: number; digest?: string | null }[];
};

/** 2026.12.3 → 20261203, as the app's versionCode. */
function rankOf(tag: string): number | null {
  const match = TAG.exec(tag);
  if (!match) return null;
  const [year, month, patch] = match.slice(1).map(Number) as [number, number, number];
  return (year * 100 + month) * 100 + patch;
}

function newestOf(releases: Release[]): AppRelease | null {
  let newest: AppRelease | null = null;
  let best = 0;
  for (const release of releases) {
    const rank = rankOf(release.tag_name);
    if (rank === null || release.draft || release.prerelease || rank <= best) continue;
    const apk = release.assets.find((a) => a.name.endsWith(".apk") && a.state === "uploaded");
    if (!apk) continue;
    best = rank;
    newest = {
      version: release.tag_name.slice("android-".length),
      assetId: apk.id,
      size: apk.size,
      sha256: apk.digest?.startsWith("sha256:") ? apk.digest.slice("sha256:".length) : null,
    };
  }
  return newest;
}

export function createAppReleases(
  token: string,
  userAgent: string,
  fetchFn: typeof fetch = fetch,
): AppReleases {
  const headers = {
    authorization: `Bearer ${token}`,
    "user-agent": userAgent,
    "x-github-api-version": "2022-11-28",
  };
  return {
    async newest() {
      // The server's releases are in the same list, newest first.
      for (let page = 1; ; page++) {
        const releases = await fetchJson<Release[]>(
          fetchFn,
          "GitHub",
          `${REPOSITORY}/releases?per_page=${PAGE}&page=${page}`,
          { headers: { ...headers, accept: "application/vnd.github+json" } },
        );
        const found = newestOf(releases);
        if (found || releases.length < PAGE) return found;
      }
    },

    async download({ assetId }) {
      // The time limit is for the start of the answer: the file itself may take longer.
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), DOWNLOAD_TIMEOUT_MS);
      try {
        let res = await fetchFn(`${REPOSITORY}/releases/assets/${assetId}`, {
          headers: { ...headers, accept: "application/octet-stream" },
          redirect: "manual",
          signal: abort.signal,
        });
        // Usually a signed address on another host, which must not see the token.
        const location = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && location)
          res = await fetchFn(location, { signal: abort.signal });
        if (!res.ok || !res.body)
          throw new IntegrationError(`GitHub answered ${res.status} for the APK`, 502, res.status);
        return res.body;
      } catch (err) {
        if (err instanceof IntegrationError) throw err;
        throw new IntegrationError("GitHub can't be reached for the APK", 503);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
