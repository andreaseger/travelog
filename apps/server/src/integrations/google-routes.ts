import { toGoogle } from "@travelog/domain/rules";
import type { HopMode } from "@travelog/domain/schema";
import { fetchJson } from "./http.ts";
import type { LatLng, RoutePair, RouteResult, RoutesProvider } from "./types.ts";

// Google Routes API, computeRouteMatrix. Matrices are billed per element (origins × destinations),
// and a Day Plan needs only consecutive pairs, so pairs are grouped by origin: a linear day costs
// one element per Hop, and several Hops from the same place share one request.

const URL = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix";
/** `status` must be in the mask, or failed elements look OK. */
const MASK = "originIndex,destinationIndex,status,condition,distanceMeters,duration";
/** Transit matrices allow 100 elements; stay well below. */
const MAX_DESTINATIONS = 25;

const TRAVEL_MODE: Record<HopMode, string> = {
  walk: "WALK",
  transit: "TRANSIT",
  taxi: "DRIVE",
  car: "DRIVE",
};

type Element = {
  originIndex?: number;
  destinationIndex?: number;
  status?: { code?: number; message?: string };
  condition?: string;
  distanceMeters?: number;
  duration?: string;
};

const waypoint = (p: LatLng) => {
  const { lat, lng } = toGoogle(p);
  return { waypoint: { location: { latLng: { latitude: lat, longitude: lng } } } };
};

/** "1234.5s" → minutes, rounded up. */
function minutesOf(duration: string | undefined): number | null {
  const seconds = Number(duration?.replace(/s$/, ""));
  return Number.isFinite(seconds) ? Math.ceil(seconds / 60) : null;
}

export function createGoogleRoutes(apiKey: string, fetchFn: typeof fetch = fetch): RoutesProvider {
  async function matrix(
    origin: LatLng,
    destinations: LatLng[],
    mode: HopMode,
    departAt: Date | undefined,
  ): Promise<(RouteResult | null)[]> {
    const travelMode = TRAVEL_MODE[mode];
    const body = {
      origins: [waypoint(origin)],
      destinations: destinations.map(waypoint),
      travelMode,
      // Only transit may depart in the past; a past time elsewhere is an error, and "now" is fine.
      ...(travelMode === "TRANSIT" && departAt ? { departureTime: departAt.toISOString() } : {}),
    };
    const elements = await fetchJson<Element[]>(fetchFn, "Google Routes", URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey, "x-goog-fieldmask": MASK },
      body: JSON.stringify(body),
    });
    const out: (RouteResult | null)[] = destinations.map(() => null);
    for (const e of elements) {
      const i = e.destinationIndex ?? 0;
      if (e.status?.code || e.condition !== "ROUTE_EXISTS") continue;
      const minutes = minutesOf(e.duration);
      if (minutes !== null && i < out.length) out[i] = { minutes, meters: e.distanceMeters ?? null };
    }
    return out;
  }

  return {
    source: "google",
    supports: () => true,
    async durations(pairs: RoutePair[], mode: HopMode) {
      const byOrigin = new Map<string, number[]>();
      pairs.forEach((p, i) => {
        const key = `${p.from.lat},${p.from.lng}`;
        byOrigin.set(key, [...(byOrigin.get(key) ?? []), i]);
      });
      const requests = [...byOrigin.values()].flatMap((indexes) => {
        const chunks: number[][] = [];
        for (let i = 0; i < indexes.length; i += MAX_DESTINATIONS) {
          chunks.push(indexes.slice(i, i + MAX_DESTINATIONS));
        }
        return chunks;
      });
      const results: (RouteResult | null)[] = pairs.map(() => null);
      await Promise.all(
        requests.map(async (indexes) => {
          const first = pairs[indexes[0]!]!;
          const answers = await matrix(
            first.from,
            indexes.map((i) => pairs[i]!.to),
            mode,
            first.departAt,
          );
          indexes.forEach((pairIndex, k) => (results[pairIndex] = answers[k] ?? null));
        }),
      );
      return results;
    },
  };
}
