import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
// oxlint-disable-next-line import/default -- Vite makes it: the address of the file
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";
import { Loading } from "../../components/index.ts";
import styles from "./Documents.module.css";

// PDFs are drawn by pdf.js, as an installed app on Android shows none by itself and one on iOS only
// the first page. Only what is in sight is drawn: phones give canvases little memory.

GlobalWorkerOptions.workerSrc = workerUrl;

/** The most pixels one page is drawn with; Safari shows nothing at all above about 16 million. */
const MAX_PIXELS = 12_000_000;

/** All pages below each other. At zoom 1 a page is as wide as there is room. */
export default function PdfPages({ file, title, zoom }: { file: Blob; title: string; zoom: number }) {
  const [pages, setPages] = useState<PDFPageProxy[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    let pdf: PDFDocumentProxy | undefined;
    const open = async () => {
      const task = getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        cMapUrl: `${__PDFJS_FILES__}cmaps/`,
        standardFontDataUrl: `${__PDFJS_FILES__}standard_fonts/`,
        wasmUrl: `${__PDFJS_FILES__}wasm/`,
      });
      const opened = await task.promise;
      pdf = opened;
      if (gone) return opened.loadingTask.destroy();
      const all = await Promise.all(Array.from({ length: opened.numPages }, (_, i) => opened.getPage(i + 1)));
      if (!gone) setPages(all);
    };
    open().catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      void pdf?.loadingTask.destroy();
    };
  }, [file]);

  if (failed)
    return (
      <div className={styles.message} role="alert">
        <p>This PDF can't be shown. It may be damaged or need a password.</p>
      </div>
    );
  if (!pages)
    return (
      <div className={styles.message}>
        <Loading label={`Opening ${title}…`} />
      </div>
    );
  return (
    <div className={styles.paper}>
      {pages.map((page, i) => (
        <Page
          key={page.pageNumber}
          page={page}
          zoom={zoom}
          label={`${title}, page ${i + 1} of ${pages.length}`}
        />
      ))}
    </div>
  );
}

function Page({ page, zoom, label }: { page: PDFPageProxy; zoom: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [width, setWidth] = useState(0);
  const { width: w, height: h } = page.getViewport({ scale: 1 });

  useEffect(() => {
    const element = canvas.current!;
    const seen = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), {
      rootMargin: "100% 0px",
    });
    const sized = new ResizeObserver(() => setWidth(element.clientWidth));
    seen.observe(element);
    sized.observe(element);
    return () => {
      seen.disconnect();
      sized.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !near || !width) return;
    const wanted = (width / w) * window.devicePixelRatio;
    const scale = Math.min(wanted, Math.sqrt(MAX_PIXELS / (w * h)));
    const task = page.render(drawingOn(element, page, scale));
    task.promise.then(
      () => {},
      () => {
        // Cancelled: drawn again at another size, or closed.
      },
    );
    return () => {
      task.cancel();
      // Gives the memory back at once.
      element.width = 0;
    };
  }, [page, near, width, w, h]);

  return (
    <canvas
      ref={canvas}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- drawn here, so there is no file for an img
      role="img"
      aria-label={label}
      className={styles.sheet}
      style={{ width: `${zoom * 100}%`, aspectRatio: `${w} / ${h}` }}
    />
  );
}

function drawingOn(canvas: HTMLCanvasElement, page: PDFPageProxy, scale: number) {
  const viewport = page.getViewport({ scale });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  return { canvas, viewport };
}
