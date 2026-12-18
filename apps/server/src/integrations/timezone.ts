import tzLookup from "@photostructure/tz-lookup";

/**
 * The IANA time zone at a point, looked up offline. Close to a border it can pick a neighbouring
 * zone (usually one with the same offset), so an explicit zone always wins over this guess.
 */
export function timeZoneAt(lat: number, lng: number): string | null {
  try {
    return tzLookup(lat, lng);
  } catch {
    return null;
  }
}
