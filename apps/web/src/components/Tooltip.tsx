import { useEffect, useRef } from "react";
import styles from "./Tooltip.module.css";

/** How long the mouse rests on something before its tooltip opens, in ms. */
const DELAY = 400;
/** Space kept to the thing it is about and to the edges of the window, in px. */
const GAP = 8;

/**
 * The one tooltip of the app. Whatever carries `data-tip` gets it: icon buttons, status marks, night
 * blocks. It opens after 0.4 s under the mouse and at once on keyboard focus, never by touch. It only
 * shows what the accessible name already says, so it is hidden from screen readers.
 */
export function TooltipLayer() {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = tip.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let owner: Element | null = null;

    const hide = () => {
      clearTimeout(timer);
      owner = null;
      if (element.matches(":popover-open")) element.hidePopover();
    };
    const show = () => {
      const text = owner?.getAttribute("data-tip");
      if (!owner?.isConnected || !text) return hide();
      element.textContent = text;
      element.showPopover();
      const box = owner.getBoundingClientRect();
      const { width, height } = element.getBoundingClientRect();
      const left = box.left + box.width / 2 - width / 2;
      const below = box.bottom + GAP;
      const fitsBelow = below + height + GAP <= window.innerHeight;
      element.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - width - GAP))}px`;
      element.style.top = `${fitsBelow ? below : box.top - height - GAP}px`;
    };
    const ownerOf = (event: Event) =>
      event.target instanceof Element ? event.target.closest("[data-tip]") : null;

    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const next = ownerOf(event);
      if (next === owner) return;
      // From one to the next, such as along the night bar, it follows without the wait.
      const open = element.matches(":popover-open");
      hide();
      owner = next;
      if (next) timer = setTimeout(show, open ? 0 : DELAY);
    };
    const onFocus = (event: FocusEvent) => {
      const next = ownerOf(event);
      if (!next?.matches(":focus-visible")) return;
      hide();
      owner = next;
      show();
    };
    const listeners = [
      ["pointerover", onOver],
      ["focusin", onFocus],
      ["focusout", hide],
      ["pointerdown", hide],
      ["keydown", (event: KeyboardEvent) => event.key === "Escape" && hide()],
      ["scroll", hide],
    ] as const;
    for (const [name, listener] of listeners)
      document.addEventListener(name, listener as EventListener, { capture: true, passive: true });
    return () => {
      hide();
      for (const [name, listener] of listeners)
        document.removeEventListener(name, listener as EventListener, { capture: true });
    };
  }, []);
  return <div ref={tip} popover="manual" className={styles.tip} aria-hidden="true" />;
}
