import { useEffect, useEffectEvent, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useIsPhone } from "../lib/useMediaQuery.ts";
import { IconButton } from "./Button.tsx";
import styles from "./Sheet.module.css";
import { useToastHost } from "./Toast.tsx";

/** Bottom-sheet heights on the phone: title only, half the screen, or nearly all of it. */
export type SheetDetent = "peek" | "half" | "full";
/** The height of a bottom sheet at "peek" (`.peek` in Sheet.module.css): what it covers at least. */
export const SHEET_PEEK_HEIGHT = 112;
const detents: SheetDetent[] = ["peek", "half", "full"];

export type SheetProps = {
  /** Names the sheet, also when `tabs` stand in its place. */
  title: ReactNode;
  /** The content brings its own heading and close button; the title only names the sheet. */
  bare?: boolean;
  /** What is in it scrolls by itself, up to the edges. */
  flush?: boolean;
  children: ReactNode;
  /** One muted line below the title. */
  subtitle?: ReactNode;
  /** In place of the title: which of a few lists the sheet shows (`Tabs`). */
  tabs?: ReactNode;
  /** As high as what is in it, for a few actions; it closes by the grabber, the scrim or Esc. */
  fit?: boolean;
  /** Optional actions in the sheet header, before the close button. */
  actions?: ReactNode;
  /**
   * Modal sheets (details, row menus) sit over a scrim and trap focus; they need `open` and `onClose`.
   * A non-modal sheet stays put over the map on the phone and only changes height.
   */
  modal?: boolean;
  open?: boolean;
  onClose?: () => void;
  detent?: SheetDetent;
  onDetentChange?: (detent: SheetDetent) => void;
  /** Force a placement; by default a bottom sheet on the phone and a side drawer from the right above it. */
  placement?: "bottom" | "side";
};

/** A bottom sheet on the phone, a drawer docked on the right on bigger screens. */
export function Sheet({
  title,
  bare,
  flush,
  children,
  subtitle,
  tabs,
  fit = false,
  actions,
  modal = true,
  open = true,
  onClose,
  detent: detentProp,
  onDetentChange,
  placement,
}: SheetProps) {
  const isPhone = useIsPhone();
  const bottom = (placement ?? (isPhone ? "bottom" : "side")) === "bottom";
  const [ownDetent, setOwnDetent] = useState<SheetDetent>(modal ? "full" : "half");
  const detent = detentProp ?? ownDetent;
  const setDetent = (next: SheetDetent) => {
    setOwnDetent(next);
    onDetentChange?.(next);
  };
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!modal || !element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [modal, open]);
  useToastHost(dialog, modal && open);
  // A tap on the scrim (the dialog itself, outside the panel) closes the sheet; Esc does too.
  const closeFromScrim = useEffectEvent((event: MouseEvent) => {
    if (event.target === dialog.current) onClose?.();
  });
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const listener = (event: MouseEvent) => closeFromScrim(event);
    element.addEventListener("click", listener);
    return () => element.removeEventListener("click", listener);
  }, []);

  const onGrabberDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!panel.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startHeight: panel.current.getBoundingClientRect().height };
  };
  const onGrabberMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current || !panel.current) return;
    const height = drag.current.startHeight - (event.clientY - drag.current.startY);
    panel.current.style.height = `${Math.max(64, height)}px`;
  };
  const onGrabberUp = (event: PointerEvent<HTMLButtonElement>) => {
    const start = drag.current;
    drag.current = null;
    if (!start || !panel.current) return;
    const moved = start.startY - event.clientY;
    panel.current.style.height = "";
    if (fit) {
      if (moved < 8) onClose?.();
      return;
    }
    if (Math.abs(moved) < 8) {
      // A tap cycles through the heights.
      setDetent(detents[(detents.indexOf(detent) + 1) % detents.length]!);
      return;
    }
    const container = panel.current.parentElement?.getBoundingClientRect().height ?? window.innerHeight;
    const share = (start.startHeight + moved) / container;
    const next = share < 0.3 ? "peek" : share < 0.75 ? "half" : "full";
    if (next === "peek" && modal && moved < 0) onClose?.();
    else setDetent(next);
  };

  const body = (
    <div
      ref={panel}
      className={[
        styles.panel,
        bottom ? styles.bottom : styles.side,
        bottom && (fit ? styles.fit : styles[detent]),
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {bottom && (
        <button
          type="button"
          className={styles.grabber}
          aria-label={fit ? "Close" : `Sheet height: ${detent}. Change height`}
          onPointerDown={onGrabberDown}
          onPointerMove={onGrabberMove}
          onPointerUp={onGrabberUp}
          onKeyDown={(event) => {
            if (fit) {
              if (event.key === "Enter" || event.key === " ") onClose?.();
              return;
            }
            if (event.key === "ArrowUp") setDetent(detents[Math.min(2, detents.indexOf(detent) + 1)]!);
            else if (event.key === "ArrowDown") setDetent(detents[Math.max(0, detents.indexOf(detent) - 1)]!);
            else if (event.key === "Enter" || event.key === " ")
              setDetent(detents[(detents.indexOf(detent) + 1) % detents.length]!);
            else return;
            event.preventDefault();
          }}
        />
      )}
      {!bare && (
        <header
          className={[styles.header, tabs && styles.withTabs, fit && styles.plainHeader]
            .filter(Boolean)
            .join(" ")}
        >
          {tabs || (
            <div className={styles.heading}>
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
              {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
            </div>
          )}
          {actions}
          {onClose && !(fit && bottom) && (
            <IconButton icon="close" label="Close" tooltip={false} onClick={onClose} />
          )}
        </header>
      )}
      <div
        className={[styles.content, bare && styles.bare, flush && styles.flush].filter(Boolean).join(" ")}
        data-under-line={bare || fit || flush ? undefined : ""}
      >
        {children}
      </div>
    </div>
  );

  const named =
    bare || tabs
      ? { "aria-label": typeof title === "string" ? title : undefined }
      : { "aria-labelledby": titleId };
  if (!modal) {
    return (
      <section {...named} className={`${styles.inline} ${bottom ? "" : styles.inlineSide}`}>
        {body}
      </section>
    );
  }
  return (
    <dialog
      ref={dialog}
      {...named}
      className={`${styles.dialog} ${bottom ? styles.dialogBottom : styles.dialogSide}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
    >
      {open && body}
    </dialog>
  );
}
