import { fetchJson } from "./http.ts";
import { boxAround, mergeLines, type RouteRelation } from "./transit-lines.ts";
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

type Answer = { elements: RouteRelation[]; remark?: string };

export function createOverpass(
  userAgent: string,
  fetchFn: typeof fetch = fetch,
  gapMs = GAP_MS,
): TransitLinesProvider {
  let queue: Promise<unknown> = Promise.resolve();
  let failures = 0;
  let pausedUntil = 0;
  const inTurn = <T>(ask: () => Promise<T>): Promise<T> => {
    const answer = queue.then(ask);
    queue = answer.catch(() => {}).then(() => new Promise((resolve) => setTimeout(resolve, gapMs)));
    return answer;
  };

  async function ask(query: string): Promise<Answer> {
    if (Date.now() < pausedUntil)
      throw new IntegrationError("Overpass is left alone for now after it failed", 503);
    try {
      const answer = await fetchJson<Answer>(fetchFn, "Overpass", PUBLIC_OVERPASS, {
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
      pausedUntil = Date.now() + Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** failures++);
      throw err;
    }
  }

  return {
    async linesAround(at) {
      const box = boxAround(at, REACH_KM);
      const bbox = [box.south, box.west, box.north, box.east].map((n) => n.toFixed(4)).join();
      const { elements } = await inTurn(() =>
        ask(
          `[out:json][timeout:${QUERY_SECONDS}];` +
            `relation[type=route][route~"^(subway|light_rail|monorail|tram)$"][state!~"proposed|construction"](${bbox});` +
            `out geom(${bbox});`,
        ),
      );
      return mergeLines(elements, box);
    },
  };
}
