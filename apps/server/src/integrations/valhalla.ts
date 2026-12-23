import { distanceMeters } from "@travelog/domain/rules";
import type { HopMode } from "@travelog/domain/schema";
import { fetchJson } from "./http.ts";
import type { LatLng, RoutePair, RouteResult, RoutesProvider } from "./types.ts";

// Walking and driving times on OpenStreetMap data from Valhalla (ADR 0005). One time–distance
// matrix covers a whole day in one request. The public server (FOSSGIS) asks for fair use, about a
// request a second, so requests queue. No timetables: transit is another provider's job.

export const PUBLIC_VALHALLA = "https://valhalla1.openstreetmap.de";
const COSTING: Partial<Record<HopMode, string>> = { walk: "pedestrian", taxi: "auto", car: "auto" };
/** Pairs per request: at most 20 × 20 elements, well inside the server's limits. */
const MAX_PAIRS = 20;
/** Farther than this nobody walks a Hop, and the server would refuse the whole matrix. */
const MAX_M: Partial<Record<HopMode, number>> = { walk: 30_000, taxi: 300_000, car: 300_000 };
const GAP_MS = 1100;

type Element = { time: number | null; distance: number | null } | null;
type Matrix = { sources_to_targets: Element[][] };

export function createValhalla(
  userAgent: string,
  fetchFn: typeof fetch = fetch,
  gapMs = GAP_MS,
): RoutesProvider {
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(ask: () => Promise<T>): Promise<T> => {
    const answer = queue.then(ask);
    queue = answer.catch(() => {}).then(() => new Promise((resolve) => setTimeout(resolve, gapMs)));
    return answer;
  };

  async function matrix(pairs: RoutePair[], costing: string): Promise<(RouteResult | null)[]> {
    const points = (side: "from" | "to") => {
      const list: LatLng[] = [];
      const index = pairs.map((pair) => {
        const at = pair[side];
        const known = list.findIndex((p) => p.lat === at.lat && p.lng === at.lng);
        return known >= 0 ? known : list.push(at) - 1;
      });
      return { index, locations: list.map((p) => ({ lat: p.lat, lon: p.lng })) };
    };
    const from = points("from");
    const to = points("to");
    const body = { sources: from.locations, targets: to.locations, costing, units: "kilometers" };
    const answer = await inTurn(() =>
      fetchJson<Matrix>(fetchFn, "Valhalla", `${PUBLIC_VALHALLA}/sources_to_targets`, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": userAgent },
        body: JSON.stringify(body),
      }),
    );
    return pairs.map((_, i) => {
      const found = answer.sources_to_targets[from.index[i]!]?.[to.index[i]!];
      if (found?.time == null) return null;
      return {
        minutes: Math.ceil(found.time / 60),
        meters: found.distance == null ? null : Math.round(found.distance * 1000),
      };
    });
  }

  return {
    source: "valhalla",
    supports: (mode) => !!COSTING[mode],
    async durations(pairs, mode) {
      const results: (RouteResult | null)[] = pairs.map(() => null);
      const costing = COSTING[mode];
      if (!costing) return results;
      const near = pairs.flatMap((p, i) => (distanceMeters(p.from, p.to) <= MAX_M[mode]! ? [i] : []));
      for (let start = 0; start < near.length; start += MAX_PAIRS) {
        const chunk = near.slice(start, start + MAX_PAIRS);
        const answers = await matrix(
          chunk.map((i) => pairs[i]!),
          costing,
        );
        chunk.forEach((i, k) => (results[i] = answers[k]!));
      }
      return results;
    },
  };
}
