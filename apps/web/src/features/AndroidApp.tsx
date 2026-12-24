import { useQuery } from "@tanstack/react-query";
import { LinkButton } from "../components/index.ts";
import { send } from "../data/route.ts";
import { api } from "../lib/api.ts";
import styles from "./settings/Settings.module.css";

const RELEASE = "https://github.com/andreaseger/travelog/releases/tag/android-";

/**
 * The newest Android app, to download through the server, and its release on GitHub. Nothing when the
 * server knows of none or can't be asked; under "live", so an old version is never kept.
 */
export function AndroidApp() {
  const latest = useQuery({
    queryKey: ["live", "androidApp"],
    queryFn: () => send(api.api.android.latest.$get()),
    staleTime: 5 * 60_000,
    retry: false,
  }).data?.latest;
  if (!latest) return null;
  return (
    <>
      <p>
        Android app {latest.version} <span className={styles.muted}>({megabytes(latest.size)})</span>
      </p>
      <div className={styles.actions}>
        <LinkButton href={`/api/android/apk?version=${latest.version}`} download icon="download">
          Download APK
        </LinkButton>
        <LinkButton
          variant="text"
          icon="open_in_new"
          href={RELEASE + latest.version}
          target="_blank"
          rel="noreferrer"
        >
          Release on GitHub
        </LinkButton>
      </div>
    </>
  );
}

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;
