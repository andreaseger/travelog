import { useEffect } from "react";
import { font } from "./tokens.ts";

type Script = keyof typeof font.localScript;

/**
 * Loads the Noto family for each local script on screen, once. The CJK families are large, so
 * they are only requested when a Trip has places in that script (Google Fonts slices them by
 * unicode-range, so only the characters shown download).
 */
export function useScriptFonts(scripts: readonly Script[]) {
  const key = [...scripts].sort().join(",");
  useEffect(() => {
    for (const script of key.split(",").filter(Boolean) as Script[]) {
      const id = `font-${script}`;
      if (document.getElementById(id)) continue;
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${font.localScript[script].replaceAll(" ", "+")}:wght@400;700&display=swap`;
      document.head.append(link);
    }
  }, [key]);
}
