import { useRef, useState, type DragEvent } from "react";
import {
  DetailSection,
  Icon,
  IconButton,
  ListRow,
  Menu,
  SectionTitle,
  useToast,
  type MenuItem,
} from "../../components/index.ts";
import { dropFile, keepFile, useIsKept } from "../../data/documentFiles.ts";
import {
  useDocumentAccess,
  useDocumentMutations,
  useDocuments,
  useWatchUploads,
  type Document,
  type DocumentOwner,
  type DocumentUpload,
} from "../../data/documents.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { AddDocument } from "./AddDocument.tsx";
import { DocumentPreview, usePreviewed } from "./DocumentPreview.tsx";
import { documentIcon, documentMeta, emptyHint, ownerWord } from "./documentText.ts";
import styles from "./Documents.module.css";

/** What Paperless reads; it refuses anything else by itself. */
const ACCEPT = "application/pdf,image/*";

const titleOf = (file: File) => file.name.replace(/\.[^.]+$/, "").slice(0, 128) || "Document";
const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/**
 * The Documents of a Stay, a Leg Option, an Idea or the whole Trip: open one, add one, take one
 * away. Nothing at all on a server without Paperless.
 */
export function DocumentsSection({
  tripId,
  ownerType,
  ownerId,
  name,
  inside = false,
  onlyWithDocuments = false,
}: DocumentOwner & {
  tripId: string;
  /** What they belong to, for the names of buttons: "Lantern Hotel". */
  name: string;
  /** Part of another section, so without a frame of its own. */
  inside?: boolean;
  /** Nothing while there are none, where adding one is not what anyone is here for. */
  onlyWithDocuments?: boolean;
}) {
  const access = useDocumentAccess();
  const data = useDocuments(tripId).data;
  const isKept = useIsKept(tripId);
  const isPhone = useIsPhone();
  const toast = useToast();
  const { link, remove, restore, upload, forgetUpload } = useDocumentMutations(tripId);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState<{ key: string; title: string; mime: string }[]>([]);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const preview = usePreviewed();
  useWatchUploads(tripId);

  const owner = { ownerType, ownerId };
  const isHere = (o: DocumentOwner) => o.ownerType === ownerType && o.ownerId === ownerId;
  const documents = data?.documents.filter(isHere) ?? [];
  const uploads = data?.uploads.filter(isHere) ?? [];
  if (!access.enabled || !data) return null;
  const isEmpty = !documents.length && !uploads.length && !sending.length;
  if (onlyWithDocuments && isEmpty) return null;
  const shown = documents.find((d) => d.id === preview.id);

  const send = async (files: File[]) => {
    const fits = files.filter((f) => f.size <= access.maxBytes);
    if (fits.length < files.length)
      toast.show({ message: `Too large: at most ${Math.floor(access.maxBytes / 1024 / 1024)} MB a file` });
    if (!fits.length) return;
    setAdding(false);
    const items = fits.map((file) => ({ file, key: crypto.randomUUID(), title: titleOf(file) }));
    setSending((all) => [...all, ...items.map(({ key, title, file }) => ({ key, title, mime: file.type }))]);
    for (const { file, key, title } of items) {
      try {
        await upload.mutateAsync({ ...owner, file, title });
      } catch (error) {
        toast.show({ message: `${title} wasn't uploaded. ${(error as Error).message}`, duration: 10_000 });
      }
      setSending((all) => all.filter((s) => s.key !== key));
    }
  };

  const takeAway = (document: Document) =>
    remove.mutate(document.id, {
      onSuccess: () => {
        toast.undoable("Removed here, still in Paperless", () =>
          restore.mutate(document.id, {
            onError: () => toast.show({ message: `${document.title} wasn't linked again. Try again.` }),
          }),
        );
      },
      onError: () => toast.show({ message: `${document.title} wasn't removed. Try again.` }),
    });

  const keep = (document: Document, on: boolean) =>
    void (on ? keepFile(tripId, document.id) : dropFile(tripId, document.id)).catch((error: Error) =>
      toast.show({ message: `${document.title} isn't on this phone. ${error.message}` }),
    );

  const menuOf = (document: Document): MenuItem[] => [
    ...(document.openUrl
      ? [
          {
            id: "open",
            label: "Open in Paperless",
            icon: "open_in_new",
            onSelect: () => window.open(document.openUrl!, "_blank", "noreferrer"),
          },
        ]
      : []),
    ...(isPhone
      ? [
          isKept(document.id)
            ? {
                id: "drop",
                label: "Take off this phone",
                icon: "mobile_off",
                onSelect: () => keep(document, false),
              }
            : {
                id: "keep",
                label: "Keep on this phone",
                icon: "download",
                onSelect: () => keep(document, true),
              },
        ]
      : []),
    {
      id: "remove",
      label: `Remove from ${ownerWord[ownerType]}`,
      icon: "link_off",
      onSelect: () => takeAway(document),
    },
  ];

  const add = access.mayChoose ? (
    <IconButton
      icon={adding ? "close" : "add"}
      label={adding ? "Close" : "Add a Document"}
      aria-expanded={adding}
      onClick={() => setAdding((a) => !a)}
    />
  ) : (
    <IconButton icon="add" label="Upload a Document" onClick={() => picker.current?.click()} />
  );

  const content = (
    <>
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        data-documents-of={ownerId}
        onChange={(event) => {
          void send([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      {adding && (
        <AddDocument
          tripId={tripId}
          owner={owner}
          linking={link.isPending ? link.variables.paperlessId : null}
          onLink={(found) =>
            link.mutate(
              { ...owner, paperlessId: found.paperlessId },
              {
                onSuccess: ({ id }) => toast.undoable(`${found.title} linked`, () => remove.mutate(id)),
                onError: (error) => toast.show({ message: `${found.title} wasn't linked. ${error.message}` }),
              },
            )
          }
          onUpload={() => picker.current?.click()}
        />
      )}
      {isEmpty ? (
        !adding && <p className={styles.quiet}>{emptyHint[ownerType]}</p>
      ) : (
        <ul className={styles.rows} aria-label={`Documents of ${name}`}>
          {documents.map((document) => (
            <li key={document.id}>
              <ListRow
                media={<Icon name={documentIcon(document.mime)} className={styles.icon} />}
                title={document.title}
                meta={documentMeta(document)}
                selected={shown?.id === document.id}
                onSelect={() => preview.show(shown?.id === document.id ? null : document.id)}
                trailing={
                  <>
                    {isKept(document.id) && (
                      <Icon
                        name="download_done"
                        size={18}
                        className={styles.icon}
                        label="Kept on this phone"
                      />
                    )}
                    <Menu label={`Actions for ${document.title}`} items={menuOf(document)} />
                  </>
                }
              />
            </li>
          ))}
          {uploads.map((u) => (
            <li key={u.id}>
              <UploadRow upload={u} onForget={() => forgetUpload.mutate(u.id)} />
            </li>
          ))}
          {sending.map((s) => (
            <li key={s.key}>
              <ListRow
                media={<Icon name="progress_activity" className={styles.busy} />}
                title={s.title}
                meta="Sending it to Paperless…"
              />
            </li>
          ))}
        </ul>
      )}
      {shown && (
        <DocumentPreview key={shown.id} tripId={tripId} document={shown} onClose={() => preview.show(null)} />
      )}
    </>
  );

  const label = `Documents of ${name}`;
  return (
    // Dropping a file is the quick way beside the button, so nothing is lost without a mouse.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className={styles.drop}
      data-dropping={dropping || undefined}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(false);
        void send([...event.dataTransfer.files]);
      }}
    >
      {inside ? (
        <section className={styles.inside} aria-label={label}>
          <div className={styles.insideHead}>
            <SectionTitle as="h4">Documents</SectionTitle>
            {add}
          </div>
          {content}
        </section>
      ) : (
        <DetailSection title="Documents" label={label} action={add}>
          {content}
        </DetailSection>
      )}
    </div>
  );
}

/** A file Paperless is still reading, or why it couldn't. */
function UploadRow({ upload, onForget }: { upload: DocumentUpload; onForget: () => void }) {
  return (
    <ListRow
      media={
        <Icon
          name={upload.problem ? documentIcon(upload.mime) : "progress_activity"}
          className={upload.problem ? styles.icon : styles.busy}
        />
      }
      title={upload.title}
      meta={
        upload.problem ? <span className={styles.problem}>{upload.problem}</span> : "Paperless is reading it…"
      }
      trailing={
        upload.problem && (
          <IconButton icon="close" label={`Take ${upload.title} off the list`} onClick={onForget} />
        )
      }
    />
  );
}
