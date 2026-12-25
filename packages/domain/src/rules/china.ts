import outline from "./china-outline.json" with { type: "json" };
import type { LatLng } from "./hops.ts";

// Google draws its street map of mainland China in GCJ-02, the shifted coordinates Chinese law asks
// for, and takes the coordinates in a link as they are. Ours are WGS-84 (GPS), so their pin lands
// 100 to 700 m beside the place. What goes to Google is shifted on its way out, what comes from
// Google (pasted links, its places) is shifted back on its way in; nothing shifted is ever stored. Google's satellite pictures are not shifted, so over those the pin looks off:
// links open on the street map, so that one counts.
//
// Hong Kong, Macau, Taiwan and the neighbours are drawn in WGS-84, hence the outline
// (scripts/china-outline.ts). The Android app has the same rules in rules/China.kt.

/** Google's polyline encoding with four decimals, latitude first. */
function decode(text: string): LatLng[] {
  const ring: LatLng[] = [];
  let at = 0;
  const next = () => {
    let [value, shift, byte] = [0, 0, 32];
    while (byte >= 32) {
      byte = text.charCodeAt(at++) - 63;
      value |= (byte & 31) << shift;
      shift += 5;
    }
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  let [lat, lng] = [0, 0];
  while (at < text.length) {
    lat += next();
    lng += next();
    ring.push({ lat: lat / 1e4, lng: lng / 1e4 });
  }
  return ring;
}

function isWithin(ring: LatLng[], { lat, lng }: LatLng) {
  let within = false;
  let b = ring.at(-1)!;
  for (const a of ring) {
    if (a.lat > lat !== b.lat > lat && lng < ((b.lng - a.lng) * (lat - a.lat)) / (b.lat - a.lat) + a.lng)
      within = !within;
    b = a;
  }
  return within;
}

let rings: { mainland: LatLng[]; except: LatLng[][] } | undefined;

export function isInMainlandChina(at: LatLng): boolean {
  if (at.lat < 17 || at.lat > 54 || at.lng < 73 || at.lng > 136) return false;
  rings ??= { mainland: decode(outline.mainland), except: outline.except.map(decode) };
  return isWithin(rings.mainland, at) && !rings.except.some((ring) => isWithin(ring, at));
}

// The usual approximation of the official shift, good to a few metres.
const AXIS = 6_378_245;
const ECCENTRICITY = 0.006693421622965943;
const wave = (v: number) => Math.sin(v * Math.PI);

/** WGS-84 to GCJ-02. Only right in mainland China. */
export function toGcj02({ lat, lng }: LatLng): LatLng {
  const x = lng - 105;
  const y = lat - 35;
  const common = 0.1 * x * y + ((20 * wave(6 * x) + 20 * wave(2 * x)) * 2) / 3;
  const root = Math.sqrt(Math.abs(x));
  const north =
    -100 +
    2 * x +
    3 * y +
    0.2 * y * y +
    0.2 * root +
    common +
    ((20 * wave(y) + 40 * wave(y / 3) + 160 * wave(y / 12) + 320 * wave(y / 30)) * 2) / 3;
  const east =
    300 +
    x +
    2 * y +
    0.1 * x * x +
    0.1 * root +
    common +
    ((20 * wave(x) + 40 * wave(x / 3) + 150 * wave(x / 12) + 300 * wave(x / 30)) * 2) / 3;
  const radians = (lat * Math.PI) / 180;
  const curve = 1 - ECCENTRICITY * Math.sin(radians) ** 2;
  const meridian = (AXIS * (1 - ECCENTRICITY)) / curve ** 1.5;
  const parallel = (AXIS / Math.sqrt(curve)) * Math.cos(radians);
  return {
    lat: lat + ((north / meridian) * 180) / Math.PI,
    lng: lng + ((east / parallel) * 180) / Math.PI,
  };
}

/** Where a spot (WGS-84) is on Google's street map: shifted in mainland China, the same elsewhere. */
export const toGoogle = (at: LatLng): LatLng => (isInMainlandChina(at) ? toGcj02(at) : at);

/**
 * The spot (WGS-84) of coordinates that Google gave out. Just across the border from Shenzhen and
 * Zhuhai the same ones can mean two places, 600 m apart; there Hong Kong and Macau win.
 */
export function fromGoogle(at: LatLng): LatLng {
  if (!isInMainlandChina(at)) return at;
  // The shift has no exact way back, but it hardly changes over its own length.
  let spot = at;
  for (let i = 0; i < 4; i++) {
    const shifted = toGcj02(spot);
    spot = { lat: spot.lat + at.lat - shifted.lat, lng: spot.lng + at.lng - shifted.lng };
  }
  return isInMainlandChina(spot) ? spot : at;
}

/** The same as `toGoogle`, as a link to Google Maps has it: "31.239947,121.499710". */
export function googleSpot(at: LatLng): string {
  if (!isInMainlandChina(at)) return `${at.lat},${at.lng}`;
  const { lat, lng } = toGcj02(at);
  return `${lat.toFixed(6)},${lng.toFixed(6)}`;
}
