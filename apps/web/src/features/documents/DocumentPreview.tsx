import { useQuery } from "@tanstack/react-query";
import {
  lazy,
  Suspense,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Button, IconButton, Loading } from "../../components/index.ts";
import { isNetworkError } from "../../data/connectivity.ts";
import { readFile } from "../../data/documentFiles.ts";
import type { Document } from "../../data/documents.ts";
import { MapPlace } from "../../layouts/mapPlace.ts";
import { documentMeta } from "./documentText.ts";
import styles from "./Documents.module.css";

// pdf.js is large and few pages need it.
const PdfPages = lazy(() => import("./PdfPages.tsx"));

// One Document is open at a time, whichever list it was opened from.
let previewed: string | null = null;
const listeners = new Set<() => void>();
function show(id: string | null) {
  previewed = id;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const usePreviewed = () => ({ id: useSyncExternalStore(subscribe, () => previewed), show });

const ZOOMS = [1, 1.5, 2, 3, 4];

/**
 * A Document to read: over the map with the details still beside it, or over the whole screen where
 * there is no such place, as on the phone.
 */
export function DocumentPreview({
  tripId,
  document: shown,
  onClose,
}: {
  tripId: string;
  document: Document;
  onClose: () => void;
}) {
  const place = use(MapPlace);
  // What it belongs to went off the screen, and the Document with it.
  useEffect(
    () => () => {
      if (previewed === shown.id) show(null);
    },
    [shown.id],
  );
  const content = <Preview tripId={tripId} document={shown} onClose={onClose} />;
  if (place)
    return createPortal(
      <OverMap title={shown.title} onClose={onClose}>
        {content}
      </OverMap>,
      place,
    );
  return (
    <FullScreen title={shown.title} onClose={onClose}>
      {content}
    </FullScreen>
  );
}

type FrameProps = { title: string; onClose: () => void; children: React.ReactNode };

function OverMap({ title, onClose, children }: FrameProps) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    // Before the details, which Escape closes next.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("dialog[open], [role=menu]")) return;
      if ((event.target as Element).closest?.("input, textarea, select")) return;
      event.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);
  return (
    <section className={styles.overMap} aria-label={title}>
      {children}
    </section>
  );
}

function FullScreen({ title, onClose, children }: FrameProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return createPortal(
    <dialog
      ref={dialog}
      className={styles.fullScreen}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        // The sheet it was opened from has its own.
        event.stopPropagation();
        onClose();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

function Preview({
  tripId,
  document: shown,
  onClose,
}: {
  tripId: string;
  document: Document;
  onClose: () => void;
}) {
  const file = useQuery({
    queryKey: ["live", "documentFile", tripId, shown.id],
    queryFn: () => readFile(tripId, shown.id),
    // It can be large: gone from memory when it is closed.
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    networkMode: "always",
  });
  const [zoom, setZoom] = useState(0);
  const type = file.data?.type;
  const isImage = !!type?.startsWith("image/");
  const canZoom = isImage || type === "application/pdf";
  return (
    <>
      <header className={styles.bar}>
        <div className={styles.barText}>
          <strong>{shown.title}</strong>
          <span className={styles.quiet}>{documentMeta(shown)}</span>
        </div>
        {canZoom && (
          <>
            <IconButton
              icon="zoom_out"
              label="Smaller"
              disabled={zoom === 0}
              onClick={() => setZoom((z) => Math.max(0, z - 1))}
            />
            <IconButton
              icon="zoom_in"
              label="Larger"
              disabled={zoom === ZOOMS.length - 1}
              onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))}
            />
          </>
        )}
        {shown.openUrl && (
          <IconButton
            icon="open_in_new"
            label="Open in Paperless"
            onClick={() => window.open(shown.openUrl!, "_blank", "noreferrer")}
          />
        )}
        <IconButton icon="close" label="Close the Document" onClick={onClose} />
      </header>
      {file.isPending ? (
        <div className={styles.message}>
          <Loading label={`Opening ${shown.title}…`} />
        </div>
      ) : file.isError ? (
        <div className={styles.message} role="alert">
          <p>
            {isNetworkError(file.error)
              ? "This Document isn't on this device. It opens when you're back online."
              : `It didn't open. ${file.error.message}.`}
          </p>
          <Button busy={file.isFetching} onClick={() => void file.refetch()}>
            Try again
          </Button>
        </div>
      ) : isImage ? (
        <Picture file={file.data} title={shown.title} zoom={ZOOMS[zoom]!} />
      ) : type === "application/pdf" ? (
        <Suspense
          fallback={
            <div className={styles.message}>
              <Loading label={`Opening ${shown.title}…`} />
            </div>
          }
        >
          <PdfPages file={file.data} title={shown.title} zoom={ZOOMS[zoom]!} />
        </Suspense>
      ) : (
        <Unshown file={file.data} title={shown.title} />
      )}
    </>
  );
}

function Picture({ file, title, zoom }: { file: Blob; title: string; zoom: number }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    image.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className={styles.paper}>
      <img ref={image} alt={title} className={styles.sheet} style={{ width: `${zoom * 100}%` }} />
    </div>
  );
}

function download(file: Blob, title: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = title;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function Unshown({ file, title }: { file: Blob; title: string }) {
  return (
    <div className={styles.message}>
      <p>This kind of file can't be shown here.</p>
      <Button icon="download" onClick={() => download(file, title)}>
        Download it
      </Button>
    </div>
  );
}
