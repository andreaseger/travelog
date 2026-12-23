import { Loading } from "../../components/index.ts";
import { usePaperlessStatus } from "../../data/documents.ts";
import { formatLongDate } from "../route/format.ts";
import styles from "./Settings.module.css";

/** Whether Travelog reaches the user's Paperless, or what is wrong; it is set up on the server. */
export function PaperlessSettings() {
  const { data, isPending } = usePaperlessStatus();
  if (isPending) return <Loading rows={1} label="Asking Paperless…" />;
  if (!data) return <p className={styles.error}>This loads when you're back online.</p>;
  if (data.problem) return <p className={styles.error}>Not connected. {data.problem}.</p>;
  return (
    <>
      <p>Connected{data.version && ` to Paperless ${data.version}`}.</p>
      <p className={styles.small}>
        The Inbox shows documents with the tag “{data.tag}” that came into Paperless since{" "}
        {data.since && formatLongDate(data.since.slice(0, 10))}. Older ones are found by searching where you
        add a Document.
      </p>
      {!data.tripTags && (
        <p className={styles.small}>
          Paperless doesn't let Travelog make a tag for each Trip, so uploads only get “{data.tag}”. Give its
          Travelog user the right to add tags to change that.
        </p>
      )}
    </>
  );
}
