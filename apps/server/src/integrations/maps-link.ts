import { distanceMeters, fromGoogle, toGoogle } from "@travelog/domain/rules";
import {
  IntegrationError,
  type LatLng,
  type LinkTarget,
  type PlaceSummary,
  type SearchOptions,
} from "./types.ts";

// Google Maps links as people paste them: short links from the share menu, place pages, search
// links, plain coordinates. Everything here is offline except following a short link's redirect.
// Links have coordinates as Google's map does, what comes out is WGS-84 (`rules/china.ts`).

export type ParsedLink = { kind: "short"; url: string } | { kind: "target"; target: LinkTarget };

const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const MAX_REDIRECTS = 5;

function isGoogleHost(host: string) {
  return /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);
}

function toLatLng(lat: number, lng: number): LatLng | undefined {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng };
}

/** "35.6586,139.7454" or "35.6586, 139.7454" (also with a "loc:" prefix). */
function parseLatLngText(text: string): LatLng | undefined {
  const m = /^\s*(?:loc:)?\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  return m ? toLatLng(Number(m[1]), Number(m[2])) : undefined;
}

/** A place name in a URL that is really coordinates, e.g. 35°39'31.0"N 139°44'43.4"E. */
function looksLikeCoordinates(text: string) {
  return parseLatLngText(text) !== undefined || /^[\d.\s°'"NSEW,+-]+$/.test(text);
}

function decodePart(part: string) {
  try {
    return decodeURIComponent(part.replace(/\+/g, " ")).trim();
  } catch {
    return part.trim();
  }
}

/**
 * Reads a Google Maps URL. Short links come back as `short` (they need a redirect to be followed);
 * anything else as the place id, coordinates and name found in it. Null for links that are not
 * Google Maps or that point at nothing (e.g. directions).
 */
export function parseMapsLink(input: string): ParsedLink | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (SHORT_HOSTS.has(host)) {
    if (host === "goo.gl" && !url.pathname.startsWith("/maps")) return null;
    return { kind: "short", url: url.toString() };
  }
  // The EU cookie consent page wraps the real link.
  if (host === "consent.google.com") {
    const next = url.searchParams.get("continue");
    return next ? parseMapsLink(next) : null;
  }
  if (!isGoogleHost(host)) return null;
  const isMapsHost = host.startsWith("maps.");
  if (!isMapsHost && !url.pathname.startsWith("/maps")) return null;
  if (url.pathname.includes("/maps/dir")) return null;

  const target: LinkTarget = {};
  const params = url.searchParams;
  const path = url.pathname;

  // A place id: ?query_place_id=…, ?q=place_id:…, or "!19s<id>" in the data blob of place pages.
  const placeId =
    params.get("query_place_id") ??
    params.get("place_id") ??
    /^place_id:(.+)$/.exec(params.get("q") ?? params.get("query") ?? "")?.[1] ??
    /!19s([A-Za-z0-9_-]{10,})/.exec(path)?.[1];
  if (placeId) target.ref = `google:${placeId}`;

  // The place's own coordinates ("!3d<lat>!4d<lng>") beat the map's viewport centre ("@lat,lng").
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(path);
  const viewport = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(path);
  const q = params.get("q") ?? params.get("query") ?? params.get("destination");
  const ll = params.get("ll") ?? params.get("center");
  target.location =
    (pin && toLatLng(Number(pin[1]), Number(pin[2]))) ??
    (q ? parseLatLngText(q) : undefined) ??
    (ll ? parseLatLngText(ll) : undefined) ??
    (viewport ? toLatLng(Number(viewport[1]), Number(viewport[2])) : undefined);

  // A name: /maps/place/<name>/…, /maps/search/<text>/…, or a ?q= that is not coordinates.
  const named = /\/maps\/(?:place|search)\/([^/@]+)/.exec(path);
  const name = named ? decodePart(named[1]!) : q && !q.startsWith("place_id:") ? q.trim() : undefined;
  if (name && !looksLikeCoordinates(name)) target.name = name;

  if (!target.ref && !target.location && !target.name) return null;
  if (target.location) target.location = fromGoogle(target.location);
  else delete target.location;
  return { kind: "target", target };
}

/**
 * Parses a link, following short links (maps.app.goo.gl) through their redirects with the given
 * fetch. Null when the link leads to nothing usable.
 */
export async function resolveMapsLink(input: string, fetchFn: typeof fetch): Promise<LinkTarget | null> {
  let parsed = parseMapsLink(input);
  for (let hops = 0; parsed?.kind === "short"; hops++) {
    if (hops >= MAX_REDIRECTS) return null;
    const location = await redirectTarget(parsed.url, fetchFn);
    parsed = location ? parseMapsLink(location) : null;
  }
  return parsed?.target ?? null;
}

async function redirectTarget(url: string, fetchFn: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    await res.body?.cancel();
    const location = res.headers.get("location");
    return location ? new URL(location, url).toString() : null;
  } catch {
    return null;
  }
}

/** A searched place counts as the one in a link when it is this close to the link's pin. */
const SAME_PLACE_M = 300;

/**
 * Resolves a link and, when it names a place but carries no place id (older place pages, ?q=
 * links), looks the name up near the pin and takes the first result if it is at the pin.
 */
export async function resolveLinkWithSearch(
  url: string,
  fetchFn: typeof fetch,
  search: (query: string, near?: LatLng, options?: SearchOptions) => Promise<PlaceSummary[]>,
  options?: SearchOptions,
): Promise<LinkTarget | null> {
  const target = await resolveMapsLink(url, fetchFn);
  if (!target || target.ref || !target.name) return target;
  let best: PlaceSummary | undefined;
  try {
    [best] = await search(target.name, target.location, options);
  } catch (err) {
    // The pin and the name are enough to go on with.
    if (!target.location || !(err instanceof IntegrationError)) throw err;
    console.error(`Looking up a link's place: ${err.message}`);
  }
  if (!best?.location) return target;
  // Compared on Google's map: at the Hong Kong and Macau borders only that is unambiguous.
  const isAtPin =
    !target.location || distanceMeters(toGoogle(target.location), toGoogle(best.location)) <= SAME_PLACE_M;
  return isAtPin ? { ...target, ref: best.ref, location: target.location ?? best.location } : target;
}
