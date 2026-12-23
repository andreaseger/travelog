import { useState } from "react";
import { Button, DetailSection, IconButton, TextArea } from "../components/index.ts";
import { Markdown } from "./board/Markdown.tsx";
import styles from "./route/Route.module.css";

/** Markdown notes as a part of a pane: shown as written, edited in a text area. */
export function NotesEditor({
  title = "Notes",
  label,
  field = label,
  value,
  hint = "No notes yet.",
  busy,
  onSave,
}: {
  title?: string;
  /** Names the part: "Notes about this Leg". */
  label: string;
  /** Names the text area, if it needs more words. */
  field?: string;
  value: string;
  /** What to write here, shown while there is nothing. */
  hint?: string;
  busy: boolean;
  /** Rejects when it didn't save; the form then stays open. */
  onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const isEmpty = !value.trim();
  return (
    <DetailSection
      title={title}
      label={label}
      action={
        draft === null && (
          <IconButton
            icon={isEmpty ? "add" : "edit"}
            label={isEmpty ? "Add notes" : "Edit notes"}
            onClick={() => setDraft(value)}
          />
        )
      }
    >
      {draft !== null ? (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void onSave(draft).then(
              () => setDraft(null),
              () => {},
            );
          }}
        >
          <TextArea
            label={field}
            rows={10}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            hint="Markdown: ## for a heading, - for a list."
          />
          <div className={styles.formActions}>
            <Button type="submit" variant="primary" busy={busy}>
              Save notes
            </Button>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : isEmpty ? (
        <p className={styles.quiet}>{hint}</p>
      ) : (
        <Markdown source={value} />
      )}
    </DetailSection>
  );
}
