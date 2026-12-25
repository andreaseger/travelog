import { useServerVersion } from "../lib/config.ts";
import styles from "./ServerVersion.module.css";

/** "Travelog 2026.12.3 (dae9ec1)", or "Travelog dev" from a checkout; nothing while offline. */
export function ServerVersion({ className }: { className?: string }) {
  const server = useServerVersion().data;
  if (!server) return null;
  return (
    <p className={className}>
      Travelog {server.version}
      {server.revision && ` (${server.revision})`}
    </p>
  );
}

/** Where the source is, which the license wants everyone who uses the app to be able to find. */
export function SourceCode({ className }: { className?: string }) {
  return (
    <p className={className}>
      Free software under the{" "}
      <a
        className={styles.link}
        href="https://www.gnu.org/licenses/agpl-3.0.html"
        target="_blank"
        rel="noreferrer"
      >
        AGPL 3.0
      </a>
      .{" "}
      <a
        className={styles.link}
        href="https://github.com/andreaseger/travelog"
        target="_blank"
        rel="noreferrer"
      >
        Source code
      </a>
    </p>
  );
}

/** Credit for the bundled data, which its license asks for. */
export function DataCredits({ className }: { className?: string }) {
  return (
    <p className={className}>
      City suggestions from{" "}
      <a className={styles.link} href="https://www.geonames.org" target="_blank" rel="noreferrer">
        GeoNames
      </a>
      ,{" "}
      <a
        className={styles.link}
        href="https://creativecommons.org/licenses/by/4.0/"
        target="_blank"
        rel="noreferrer"
      >
        CC BY 4.0
      </a>
      . Places, map, public transport lines and travel times ©{" "}
      <a
        className={styles.link}
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        OpenStreetMap
      </a>{" "}
      contributors. Exchange rates: Frankfurter, from the European Central Bank and others.
    </p>
  );
}
