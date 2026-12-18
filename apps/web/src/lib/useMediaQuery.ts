import { useSyncExternalStore } from "react";
import { breakpoints, type ColourMode } from "../design/tokens.ts";

/** Live result of a CSS media query. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export type Breakpoint = keyof typeof breakpoints;

/** phone < 600, tablet 600–1023, desktop 1024–1439, wide ≥ 1440 (viewport width). */
export function useBreakpoint(): Breakpoint {
  const tablet = useMediaQuery(`(min-width: ${breakpoints.tablet}px)`);
  const desktop = useMediaQuery(`(min-width: ${breakpoints.desktop}px)`);
  const wide = useMediaQuery(`(min-width: ${breakpoints.wide}px)`);
  return wide ? "wide" : desktop ? "desktop" : tablet ? "tablet" : "phone";
}

export const useIsPhone = () => useBreakpoint() === "phone";

function readTheme() {
  return document.documentElement.dataset.theme;
}

/**
 * Light or dark, as the page shows it: the user's pick (`data-theme` on <html>) or else the system.
 * For colours CSS can't reach, such as the Google map style and its polylines.
 */
export function useColourMode(): ColourMode {
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const theme = useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => observer.disconnect();
    },
    readTheme,
    () => undefined,
  );
  if (theme === "light" || theme === "dark") return theme;
  return systemDark ? "dark" : "light";
}
