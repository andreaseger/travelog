import { googleSpot } from "@travelog/domain/rules";
import { useSyncExternalStore } from "react";

// Travelog plans; finding the way is the phone's own map app's job. These links hand a place over
// to the app picked on this device (More, "Open places in").

export type MapsPlace = {
  name: string;
  lat?: number | null;
  lng?: number | null;
  placeRef?: string | null;
  address?: string | null;
};
export type TravelMode = "walk" | "transit" | "taxi" | "car";

/** `system` is whatever answers `geo:` links: Android offers the installed map apps. */
export type MapApp = "google" | "apple" | "amap" | "system";

export const mapAppNames: Record<MapApp, string> = {
  google: "Google Maps",
  apple: "Apple Maps",
  amap: "Amap",
  system: "Maps",
};

type Links = {
  place: (place: MapsPlace) => string;
  directions: (place: MapsPlace, mode?: TravelMode | null) => string;
};

/** The exact spot when there is one, else words to search for. */
function spot(place: MapsPlace) {
  if (place.lat != null && place.lng != null) return `${place.lat},${place.lng}`;
  return [place.name, place.address].filter(Boolean).join(", ");
}
const hasSpot = (place: MapsPlace): place is MapsPlace & { lat: number; lng: number } =>
  place.lat != null && place.lng != null;

const googlePlaceId = (ref: string | null | undefined) =>
  ref?.startsWith("google:") ? ref.slice("google:".length) : null;

const googleModes = { walk: "walking", transit: "transit", taxi: "driving", car: "driving" } as const;
/** Shifted in mainland China, where Google's map is (`rules/china.ts`). */
const onGoogle = (place: MapsPlace) => (hasSpot(place) ? googleSpot(place, place.placeRef) : spot(place));
const google: Links = {
  place(place) {
    const params = new URLSearchParams({ api: "1", query: onGoogle(place) });
    const placeId = googlePlaceId(place.placeRef);
    if (placeId) params.set("query_place_id", placeId);
    return `https://www.google.com/maps/search/?${params}`;
  },
  directions(place, mode) {
    const params = new URLSearchParams({ api: "1", destination: onGoogle(place) });
    const placeId = googlePlaceId(place.placeRef);
    if (placeId) params.set("destination_place_id", placeId);
    if (mode) params.set("travelmode", googleModes[mode]);
    return `https://www.google.com/maps/dir/?${params}`;
  },
};

/**
 * A link that Travelog itself reads again, when an Inbox item becomes an Idea: with the GPS
 * coordinates as they are, since pasted links are not shifted back.
 */
export const pinLink = (at: { lat: number; lng: number }) =>
  `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: `${at.lat},${at.lng}` })}`;

const appleModes = { walk: "w", transit: "r", taxi: "d", car: "d" } as const;
// Apple Maps takes GPS coordinates in China too (tried on maps.apple.com in Shanghai and Xi'an).
const apple: Links = {
  place(place) {
    const params = new URLSearchParams({ q: place.name });
    if (hasSpot(place)) params.set("ll", spot(place));
    return `https://maps.apple.com/?${params}`;
  },
  directions(place, mode) {
    const params = new URLSearchParams({ daddr: spot(place) });
    if (mode) params.set("dirflg", appleModes[mode]);
    return `https://maps.apple.com/?${params}`;
  },
};

// Amap (Gaode) works in China, where Google's map is blocked and drawn beside its real place. It
// takes longitude first, and shifts our GPS coordinates itself when told they are WGS-84.
const amapModes = { walk: "walk", transit: "bus", taxi: "car", car: "car" } as const;
const amapCommon = { coordinate: "wgs84", src: "travelog", callnative: "1" };
const amap: Links = {
  place(place) {
    if (!hasSpot(place))
      return `https://uri.amap.com/search?${new URLSearchParams({ keyword: spot(place), ...amapCommon })}`;
    const params = { position: `${place.lng},${place.lat}`, name: place.name, ...amapCommon };
    return `https://uri.amap.com/marker?${new URLSearchParams(params)}`;
  },
  directions(place, mode) {
    if (!hasSpot(place)) return amap.place(place);
    const to = `${place.lng},${place.lat},${place.name.replaceAll(",", " ")}`;
    const params = { to, mode: amapModes[mode ?? "transit"], ...amapCommon };
    return `https://uri.amap.com/navigation?${new URLSearchParams(params)}`;
  },
};

const geo = (place: MapsPlace) =>
  hasSpot(place)
    ? `geo:${spot(place)}?q=${spot(place)}(${encodeURIComponent(place.name.replace(/[()]/g, ""))})`
    : `geo:0,0?q=${encodeURIComponent(spot(place))}`;
/** `geo:` has no directions: the app opens on the place, one tap from its own route button. */
const system: Links = { place: geo, directions: geo };

const apps: Record<MapApp, Links> = { google, apple, amap, system };

const KEY = "travelog:mapApp";
const listeners = new Set<() => void>();
const isAndroid = () => /Android/i.test(navigator.userAgent);

/** The apps this device can open; only Android answers `geo:` links. */
export const mapAppChoices = (): MapApp[] =>
  isAndroid() ? ["google", "system", "amap"] : ["google", "apple", "amap"];

function chosenApp(): MapApp {
  try {
    const saved = localStorage.getItem(KEY) as MapApp | null;
    if (saved && mapAppChoices().includes(saved)) return saved;
  } catch {
    // Storage blocked: the default.
  }
  return "google";
}

export function chooseMapApp(app: MapApp) {
  try {
    localStorage.setItem(KEY, app);
  } catch {
    // Storage blocked: the choice isn't kept.
  }
  listeners.forEach((listener) => listener());
}

export function mapLinks(app: MapApp) {
  // A web address opens beside Travelog; `geo:` never becomes a page, so it needs no tab.
  const link = (href: string) =>
    app === "system" ? { href } : { href, target: "_blank", rel: "noopener" as const };
  return {
    app,
    name: mapAppNames[app],
    place: (place: MapsPlace) => link(apps[app].place(place)),
    directions: (place: MapsPlace, mode?: TravelMode | null) => link(apps[app].directions(place, mode)),
    /** For menu items, which are not links. */
    open: (href: string) =>
      app === "system" ? window.location.assign(href) : window.open(href, "_blank", "noopener"),
  };
}

/** Links to places in the map app picked on this device, spread onto a link: `{...maps.place(idea)}`. */
export function useMapLinks() {
  const app = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, chosenApp);
  return mapLinks(app);
}
