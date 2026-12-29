import { useEffect } from "react";
import type { font } from "./tokens.ts";

type Script = keyof typeof font.localScript;

/** Each family's @font-face rules, split by unicode-range into about a hundred small files. */
const scriptFaces: Record<Script, () => Promise<unknown>> = {
  ja: () => import("@fontsource-variable/noto-sans-jp/wght.css"),
  ko: () => import("@fontsource-variable/noto-sans-kr/wght.css"),
  "zh-Hans": () => import("@fontsource-variable/noto-sans-sc/wght.css"),
};

/**
 * Loads the Noto family for each local script on screen, once. Only the @font-face rules load
 * here; the browser then fetches just the slices holding the characters shown, and the service
 * worker keeps those for offline use.
 */
export function useScriptFonts(scripts: readonly Script[]) {
  const key = [...scripts].sort().join(",");
  useEffect(() => {
    for (const script of key.split(",").filter(Boolean) as Script[]) void scriptFaces[script]();
  }, [key]);
}

/** The scripts of the cities these places are in. */
export const scriptsOf = (places: readonly { city: { lang: string | null } | null }[]) =>
  [...new Set(places.map((p) => p.city?.lang))].filter(
    (lang): lang is Script => !!lang && lang in scriptFaces,
  );
