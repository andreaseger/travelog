import { useQuery } from "@tanstack/react-query";
import { transitLinesQuery, type TransitLine } from "../data/transit.ts";
import { mapColour, type MapLook } from "../design/tokens.ts";
import type { LinesState } from "./MapLayers.tsx";
import { transitGeoJson } from "./transit.ts";
import type { MapViewProps } from "./types.ts";

/** An address per city and ground, never taken back: they are few and well under 100 KB each. */
const addresses = new WeakMap<readonly TransitLine[], Map<string, string>>();

function addressOf(lines: readonly TransitLine[], look: MapLook) {
  const ground = mapColour(look);
  const own = addresses.get(lines) ?? new Map<string, string>();
  addresses.set(lines, own);
  let url = own.get(ground.land);
  if (!url) {
    const json = JSON.stringify(transitGeoJson(lines, ground));
    url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    own.set(ground.land, url);
  }
  return url;
}

/**
 * The lines of the city a map is about, asked for only while the switch is on. The style gets them as
 * an address, so it stays small enough to compare on every render.
 */
export function useTransitLayer(
  city: MapViewProps["city"],
  on: boolean,
  look: MapLook,
): { url: string | null; state?: LinesState } {
  const enabled = on && !!city;
  const { data, isError } = useQuery({
    ...transitLinesQuery(city?.tripId ?? "", city?.destinationId ?? ""),
    enabled,
  });
  if (!enabled) return { url: null };
  if (data) return { url: data.length ? addressOf(data, look) : null };
  return { url: null, state: isError ? "failed" : "loading" };
}
