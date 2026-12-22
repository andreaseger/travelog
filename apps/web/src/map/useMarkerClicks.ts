import { useEffect, useEffectEvent, useState, type MouseEvent } from "react";

/** A second click this soon and this close to the first belongs to the same marker. */
const DOUBLE_MS = 500;
const DOUBLE_PX = 8;

/** Everything a second click sends that a map would zoom on. */
const SWALLOWED = ["dblclick", "touchstart"] as const;

type At = { clientX: number; clientY: number };

/**
 * Clicks on markers, shared by every renderer, so a double-click on a marker is two clicks on that
 * marker and never a zoom. The first click may move things (a detail pane opens, the map shifts),
 * so the second one is caught wherever it lands.
 */
export function useMarkerClicks(onMarkerClick: ((id: string) => void) | undefined) {
  const [first, setFirst] = useState<{ id: string; at: At } | null>(null);
  const click = useEffectEvent((id: string) => onMarkerClick?.(id));

  useEffect(() => {
    if (!first) return;
    const same = (at: At | undefined) =>
      !!at && Math.hypot(at.clientX - first.at.clientX, at.clientY - first.at.clientY) <= DOUBLE_PX;
    const second = (event: globalThis.MouseEvent) => {
      if (!same(event)) return;
      event.stopPropagation();
      event.preventDefault();
      document.removeEventListener("click", second, true);
      click(first.id);
    };
    const swallow = (event: Event) => {
      const at = "touches" in event ? (event as TouchEvent).touches[0] : (event as globalThis.MouseEvent);
      if (same(at)) event.stopPropagation();
    };
    document.addEventListener("click", second, true);
    for (const type of SWALLOWED) document.addEventListener(type, swallow, { capture: true, passive: true });
    const timer = setTimeout(() => setFirst(null), DOUBLE_MS);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", second, true);
      for (const type of SWALLOWED) document.removeEventListener(type, swallow, { capture: true });
    };
  }, [first]);

  return (
    onMarkerClick &&
    ((id: string, event: MouseEvent) => {
      onMarkerClick(id);
      // `detail` is 0 for Enter and Space, which have no position and need no help.
      if (event.detail > 0) setFirst({ id, at: { clientX: event.clientX, clientY: event.clientY } });
    })
  );
}
