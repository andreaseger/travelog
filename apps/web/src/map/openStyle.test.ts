import { expect, test } from "vite-plus/test";
import { openStyle } from "./openStyle.ts";

// The Android app draws the same map from these files: each look without public transport, with railways and
// stations, and with the lines of a city, which the app puts in place of "%LINES%". After changing the
// style, write them again with `bun run test:web -u`.
const looks = (["light", "dark"] as const).flatMap((mode) => [
  { mode, style: "quiet" as const, name: mode },
  ...(["natural", "outdoors", "city"] as const).map((style) => ({ mode, style, name: `${mode}-${style}` })),
]);
/** Its copy in the app, packed from the folder it is in here (build.gradle.kts). */
const highSpeedUrl = "asset://high-speed-rail.json";
const transports = [
  { layers: { transport: false }, suffix: "" },
  { layers: { transport: true, highSpeedUrl }, suffix: "-railways" },
  { layers: { transport: true, highSpeedUrl, transitUrl: "%LINES%" }, suffix: "-lines" },
];
const files = looks.flatMap(({ name, ...look }) =>
  transports.map(({ layers, suffix }) => ({ file: `map-${name}${suffix}.json`, look, layers })),
);

test.each(files)("the Android app has the map's style, $file", async ({ file, look, layers }) => {
  const style = openStyle({ ...look, colouredStops: false }, [], null, [], layers);
  await expect(`${JSON.stringify(style)}\n`).toMatchFileSnapshot(
    `../../../android/app/src/main/assets/${file}`,
  );
});
