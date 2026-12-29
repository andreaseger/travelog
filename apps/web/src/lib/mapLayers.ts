import { useSyncExternalStore } from "react";
import type { MapStyle } from "../design/tokens.ts";

// What this device's maps show besides the trip: picked with the layers button on any map, or in
// Settings under "This device". Every open map follows at once.

export type MapLayers = {
  /** Our greys, or a ground with colours: for everything, for nature or for towns. */
  style: MapStyle;
  /** Railways and stations, and subway and tram lines in their own colours. */
  transport: boolean;
};

const KEY = "travelog:mapLayers";
const styles: readonly MapStyle[] = ["quiet", "natural", "outdoors", "city"];
const usual: MapLayers = { style: "quiet", transport: false };
const listeners = new Set<() => void>();

function read(): MapLayers {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<MapLayers>;
    return {
      style: styles.find((style) => style === saved.style) ?? "quiet",
      transport: saved.transport === true,
    };
  } catch {
    return usual;
  }
}
let current = read();

export const mapLayers = () => current;

export function setMapLayers(change: Partial<MapLayers>) {
  current = { ...current, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  listeners.forEach((listener) => listener());
}

/** Another tab changed it. */
function onStorage(event: StorageEvent) {
  if (event.key !== KEY) return;
  current = read();
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}

export const useMapLayers = () => useSyncExternalStore(subscribe, mapLayers);
