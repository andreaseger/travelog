import { useSyncExternalStore } from "react";
import { breakpoints } from "../design/tokens.ts";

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
