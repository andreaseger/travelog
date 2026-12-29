import { fetchJson } from "./http.ts";
import { boxAround, mergeLines, mergePaths, type RouteRelation } from "./transit-lines.ts";
import { IntegrationError, type TransitLinesProvider } from "./types.ts";

// Subway, light rail, monorail and tram lines on OpenStreetMap data from the Overpass API (ADR 0005).
// The public server asks for fair use: one request at a time, and after a failure (busy, 429, 504)
// it is left alone, twice as long each time.

export const PUBLIC_OVERPASS = "https://overpass-api.de/api/interpreter";
/** Around the Destination: a city with its suburbs and usually its airport line. */
const REACH_KM = 18;
const QUERY_SECONDS = 60;
const GAP_MS = 2000;
const FIRST_PAUSE_MS = 60_000;
const LONGEST_PAUSE_MS = 60 * 60_000;

/**
 * South, west, north, east: the parts of the world with high-speed railways, each small enough that
 * working through it doesn't keep other requests waiting.
 */
const HIGH_SPEED_PARTS = [
  [27, -12, 72, 3],
  [27, 3, 72, 10],
  [27, 10, 72, 20],
  [27, 20, 72, 50],
  [0, -30, 27, 72],
  [0, 72, 55, 105],
  [0, 105, 28, 110],
  [28, 105, 55, 110],
  [0, 110, 20, 150],
  [20, 110, 28, 116],
  [28, 110, 34, 116],
  [34, 110, 55, 116],
  [20, 116, 30, 119],
  [20, 119, 30, 122],
  [30, 116, 33, 122],
  [33, 116, 37, 122],
  [37, 116, 55, 122],
  [20, 122, 50, 132],
  [20, 132, 50, 150],
  [-50, 90, 0, 155],
  [-60, -170, 72, -30],
] as const;
/** How far such a line may be off its track: less than its own width where it is drawn, up to zoom 12. */
const HIGH_SPEED_TOLERANCE_M = 80;
/** How often each part is asked for before giving up. */
const TRIES = 3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Answer<T = RouteRelation> = { elements: T[]; remark?: string };
type Way = Pick<NonNullable<RouteRelation["members"]>[number], "type" | "geometry">;

export function createOverpass(
  userAgent: string,
  fetchFn: typeof fetch = fetch,
  gapMs = GAP_MS,
  firstPauseMs = FIRST_PAUSE_MS,
): TransitLinesProvider {
  let queue: Promise<unknown> = Promise.resolve();
  let failures = 0;
  let pausedUntil = 0;
  const inTurn = <T>(ask: () => Promise<T>): Promise<T> => {
    const answer = queue.then(ask);
    queue = answer.catch(() => {}).then(() => sleep(gapMs));
    return answer;
  };

  async function ask<T>(query: string): Promise<Answer<T>> {
    if (Date.now() < pausedUntil)
      throw new IntegrationError("Overpass is left alone for now after it failed", 503);
    try {
      const answer = await fetchJson<Answer<T>>(fetchFn, "Overpass", PUBLIC_OVERPASS, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": userAgent },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout((QUERY_SECONDS + 15) * 1000),
      });
      // Out of time or memory it still answers 200, with a part of the lines or none.
      if (/error/i.test(answer.remark ?? "")) throw new IntegrationError(`Overpass: ${answer.remark}`);
      failures = 0;
      return answer;
    } catch (err) {
      pausedUntil = Date.now() + Math.min(LONGEST_PAUSE_MS, firstPauseMs * 2 ** failures++);
      throw err;
    }
  }

  /** For what nobody waits for on a screen: waits out the pauses and asks again. */
  async function patiently<T>(request: () => Promise<Answer<T>>): Promise<T[]> {
    for (let left = TRIES - 1; ; left--) {
      try {
        return (await request()).elements;
      } catch (err) {
        if (!left) throw err;
        console.warn(`Asking again in a while: ${(err as Error).message}`);
        await sleep(pausedUntil - Date.now());
      }
    }
  }

  return {
    async linesAround(at) {
      const box = boxAround(at, REACH_KM);
      const bbox = [box.south, box.west, box.north, box.east].map((n) => n.toFixed(4)).join();
      const { elements } = await inTurn(() =>
        ask<RouteRelation>(
          `[out:json][timeout:${QUERY_SECONDS}];` +
            `relation[type=route][route~"^(subway|light_rail|monorail|tram)$"][state!~"proposed|construction"](${bbox});` +
            `out geom(${bbox});`,
        ),
      );
      return mergeLines(elements, box);
    },

    async highSpeedRail() {
      const paths: [number, number][][] = [];
      for (const part of HIGH_SPEED_PARTS) {
        const query =
          `[out:json][timeout:${QUERY_SECONDS}][bbox:${part.join()}];` +
          `way[railway=rail][highspeed=yes][!service][usage!=test];out ids geom;`;
        const members = await patiently(() => inTurn(() => ask<Way>(query)));
        // Large answers in a row are refused; and a city's lines can be asked for in between.
        await sleep(gapMs * 2);
        const [south, west, north, east] = part;
        paths.push(...mergePaths([{ members }], { south, west, north, east }, HIGH_SPEED_TOLERANCE_M));
      }
      if (!paths.length) throw new IntegrationError("Overpass knows no high-speed railways");
      const round = (n: number) => Math.round(n * 1e4) / 1e4;
      return paths.map((path) => path.map(([lng, lat]) => [round(lng), round(lat)]));
    },
  };
}
