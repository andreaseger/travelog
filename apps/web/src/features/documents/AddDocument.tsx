import { useEffect, useState } from "react";
import { Button, Icon, ListRow, SectionTitle, separated, TextField } from "../../components/index.ts";
import { useFindDocuments, type DocumentOwner, type FoundDocument } from "../../data/documents.ts";
import { containsText, documentIcon, documentMeta } from "./documentText.ts";
import styles from "./Documents.module.css";

/** Finding a document in Paperless, what probably belongs here first, or uploading a file. */
export function AddDocument({
  tripId,
  owner,
  linking,
  onLink,
  onUpload,
}: {
  tripId: string;
  owner: DocumentOwner;
  /** The one that is being linked. */
  linking: number | null;
  onLink: (document: FoundDocument) => void;
  onUpload: () => void;
}) {
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const pause = setTimeout(() => setTyped(text.trim()), 300);
    return () => clearTimeout(pause);
  }, [text]);
  const found = useFindDocuments(tripId, owner, typed);
  const searching = typed.length > 1;
  const list = found.data ?? [];
  return (
    <div className={styles.add}>
      <TextField
        type="search"
        label="Search Paperless"
        icon="search"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div aria-live="polite">
        {found.isError ? (
          <p className={styles.problem}>{found.error.message}.</p>
        ) : found.isFetching && !found.data ? (
          <p className={styles.quiet}>{searching ? "Searching…" : "Looking for what may belong here…"}</p>
        ) : list.length ? (
          <>
            <SectionTitle as="h4" className={styles.found}>
              {searching ? "Found in Paperless" : "May belong here"}
            </SectionTitle>
            <ul className={styles.rows}>
              {list.map((document) => (
                <li key={document.paperlessId}>
                  <ListRow
                    media={<Icon name={documentIcon(document.mime)} className={styles.icon} />}
                    title={document.title}
                    meta={separated([
                      document.reason && containsText(document.reason),
                      documentMeta(document),
                    ])}
                    trailing={
                      document.linked ? (
                        <span className={styles.quiet}>Linked</span>
                      ) : (
                        <Button
                          aria-label={`Link ${document.title}`}
                          busy={linking === document.paperlessId}
                          onClick={() => onLink(document)}
                        >
                          Link
                        </Button>
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className={styles.quiet}>
            {searching
              ? `Nothing in Paperless has “${typed}” in it.`
              : "Nothing in Paperless matches this yet."}
          </p>
        )}
      </div>
      <div>
        <Button icon="upload" onClick={onUpload}>
          Upload a file
        </Button>
      </div>
    </div>
  );
}
