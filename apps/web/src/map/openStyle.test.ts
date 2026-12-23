import { expect, test } from "vite-plus/test";
import { openStyle } from "./openStyle.ts";

// The Android app draws the same map from these files. After changing the style, write them again with
// `bun run test:web -u`.
test.each(["light", "dark"] as const)("the Android app has the map's style, %s", async (mode) => {
  const style = openStyle({ mode, colouredStops: false }, []);
  await expect(`${JSON.stringify(style)}\n`).toMatchFileSnapshot(
    `../../../android/app/src/main/assets/map-${mode}.json`,
  );
});
