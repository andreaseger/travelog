import { useMemo, useSyncExternalStore } from "react";
import { breakpoints, type ColourMode, type Look } from "../design/tokens.ts";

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

/** Whether this is a phone right now, for a route to decide where to go before anything renders. */
export const isPhoneNow = () => window.matchMedia(`(max-width: ${breakpoints.tablet - 0.02}px)`).matches;

export const useIsPhone = () => useBreakpoint() === "phone";

/** Live value of a `data-` attribute on <html>, where data/look.ts puts how the app looks. */
function useRootData(name: "theme" | "stops"): string | undefined {
  return useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: [`data-${name}`] });
      return () => observer.disconnect();
    },
    () => document.documentElement.dataset[name],
    () => undefined,
  );
}

/** Light or dark, as the page shows it: the user's pick (`data-theme` on <html>) or else the system. */
function useColourMode(): ColourMode {
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const theme = useRootData("theme");
  if (theme === "light" || theme === "dark") return theme;
  return systemDark ? "dark" : "light";
}

/** The mode and whether Stops are coloured: for colours CSS can't reach, such as a map's lines. */
export function useLook(): Look {
  const mode = useColourMode();
  const colouredStops = useRootData("stops") === "coloured";
  return useMemo(() => ({ mode, colouredStops }), [mode, colouredStops]);
}
