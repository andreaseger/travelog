import { useEffect, useEffectEvent } from "react";

/**
 * Runs `onEscape` for an Escape nobody else had a use for: a menu, a list of suggestions and a sheet
 * close first. While a form is open in the details it does nothing, as what was typed would be gone.
 */
export function useEscape(onEscape: (() => void) | null) {
  const active = onEscape !== null;
  const run = useEffectEvent(() => onEscape?.());
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if ((event.target as Element).closest?.("input, textarea, select, dialog")) return;
      if (document.querySelector("dialog[open], [data-details] form")) return;
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
