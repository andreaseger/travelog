import { useSyncExternalStore } from "react";
import { addDays } from "@travelog/domain/rules";
import type { Idea } from "./board.ts";
import type { Document } from "./documents.ts";
import { ApiError } from "./route.ts";
import type { Overview } from "./trip.ts";

// The files of Documents on this device, in a cache of their own: the server tells browsers to keep
// none, so nothing of them is left once this cache is gone (signing out).

const CACHE = "travelog-documents";
/** Why a file is here, as a header on the kept answer. */
const KEPT = "x-kept";
/** "auto": the next days need it; it goes again after them. "chosen": until the user says otherwise. */
type Kept = "auto" | "chosen";

const KEEP_DAYS = 7;
const KEEP_BYTES = 50 * 1024 * 1024;
/** For a file whose size Paperless didn't tell. */
const GUESSED_BYTES = 2 * 1024 * 1024;

const fileUrl = (tripId: string, id: string) =>
  `/api/trips/${encodeURIComponent(tripId)}/documents/${encodeURIComponent(id)}/file`;

/** Signed out: nothing is kept any more, also not by what is still running. */
let stopped = false;
/** Cache Storage is missing on plain http, and refuses in some private windows. */
const openCache = () =>
  stopped || typeof caches === "undefined" ? Promise.resolve(null) : caches.open(CACHE).catch(() => null);

// Which files are here, for the marks on the rows.

let kept: ReadonlyMap<string, Kept> = new Map();
let loaded = false;
const listeners = new Set<() => void>();
function setKept(next: ReadonlyMap<string, Kept>) {
  kept = next;
  for (const listener of listeners) listener();
}
async function readKept() {
  const cache = await openCache();
  const found = new Map<string, Kept>();
  for (const request of (await cache?.keys()) ?? []) {
    const answer = await cache!.match(request);
    found.set(new URL(request.url).pathname, answer?.headers.get(KEPT) === "chosen" ? "chosen" : "auto");
  }
  setKept(found);
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!loaded) {
    loaded = true;
    void readKept().catch(() => {});
  }
  return () => void listeners.delete(listener);
}

/** Whether a Document's file is on this device, and why. */
export function useIsKept(tripId: string) {
  const all = useSyncExternalStore(subscribe, () => kept);
  return (id: string) => all.get(fileUrl(tripId, id)) ?? null;
}

async function fetchFile(url: string): Promise<Response> {
  const res = await fetch(url);
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(res.status, said?.error ?? `Request failed (${res.status})`);
}

/** A Document's file, from this device when it is here. */
export async function readFile(tripId: string, id: string): Promise<Blob> {
  const url = fileUrl(tripId, id);
  const here = await (await openCache())?.match(url);
  return (here ?? (await fetchFile(url))).blob();
}

async function store(url: string, why: Kept) {
  const cache = await openCache();
  if (!cache) return;
  const res = (await cache.match(url)) ?? (await fetchFile(url));
  const headers = { "content-type": res.headers.get("content-type") ?? "", [KEPT]: why };
  const file = await res.blob();
  if (stopped) return;
  await cache.put(url, new Response(file, { headers }));
  setKept(new Map(kept).set(url, why));
}
async function drop(urls: string[]) {
  if (!urls.length) return;
  const cache = await openCache();
  for (const url of urls) await cache?.delete(url);
  setKept(new Map([...kept].filter(([url]) => !urls.includes(url))));
}

/** "Keep on this phone", until the user takes it off again. */
export const keepFile = (tripId: string, id: string) => store(fileUrl(tripId, id), "chosen");
export const dropFile = (tripId: string, id: string) => drop([fileUrl(tripId, id)]);

/** Signing out: no file stays on this device. */
export async function forgetFiles() {
  stopped = true;
  if (typeof caches !== "undefined") await caches.delete(CACHE).catch(() => false);
  setKept(new Map());
}
/**
 * The Documents the next days need, nearest first, as many as fit: of Stays, chosen Leg Options and
 * Visits in the next week, and those for the whole Trip while it is on or about to start.
 */
export function documentsToKeep(
  documents: readonly Document[],
  overview: Pick<Overview, "trip" | "stops" | "legs">,
  ideas: readonly Pick<Idea, "id" | "visits">[],
  today: string,
  budget = KEEP_BYTES,
): Document[] {
  const until = addDays(today, KEEP_DAYS);
  const stays = overview.stops.flatMap((s) => s.stays);
  const from = (start: string, end = start) =>
    start <= until && end >= today ? (start > today ? start : today) : null;
  /** The first of the next days it is needed on, or null. */
  const neededOn = ({ ownerType, ownerId }: Document): string | null => {
    if (ownerType === "trip") return from(overview.trip.startDate, overview.trip.endDate);
    if (ownerType === "stay") {
      const stay = stays.find((s) => s.id === ownerId);
      return stay ? from(stay.checkInDate, stay.checkOutDate) : null;
    }
    if (ownerType === "legOption") {
      const leg = overview.legs.find((l) => l.rides.some((r) => r.optionId === ownerId));
      if (!leg) return null;
      const rides = leg.selected?.segments ?? [];
      const day =
        overview.stops.find((s) => s.id === leg.fromStopId)?.departDate ??
        overview.stops.find((s) => s.id === leg.toStopId)?.arriveDate;
      const start = rides[0]?.departDate ?? day;
      return start ? from(start, rides.at(-1)?.arriveDate ?? start) : null;
    }
    const days = ideas.find((i) => i.id === ownerId)?.visits.map((v) => v.date) ?? [];
    return days.flatMap((day) => from(day) ?? []).sort()[0] ?? null;
  };
  let room = budget;
  return documents
    .map((document) => ({ document, day: neededOn(document) }))
    .filter((d) => d.day !== null)
    .sort((a, b) => a.day!.localeCompare(b.day!))
    .flatMap(({ document }) => {
      const bytes = document.size ?? GUESSED_BYTES;
      if (bytes > room) return [];
      room -= bytes;
      return document;
    });
}

let running = Promise.resolve();

/**
 * Brings the files on this phone in line: fetches what the next days need, and lets go of what they
 * don't, of what is no longer linked, and of Trips the user isn't in any more.
 */
export function syncKeptFiles(
  tripId: string,
  documents: readonly Document[],
  needed: readonly Document[],
  tripIds: readonly string[] | undefined,
): Promise<void> {
  running = running
    .then(async () => {
      if (stopped) return;
      await readKept();
      const linked = new Set(documents.map((d) => fileUrl(tripId, d.id)));
      const wanted = needed.map((d) => fileUrl(tripId, d.id));
      const here = fileUrl(tripId, "").split("/documents/")[0]!;
      const trips = tripIds?.map((id) => fileUrl(id, "").split("/documents/")[0]!);
      await drop(
        [...kept].flatMap(([url, why]) => {
          const trip = url.split("/documents/")[0]!;
          if (trip !== here) return trips && !trips.includes(trip) ? url : [];
          return !linked.has(url) || (why === "auto" && !wanted.includes(url)) ? url : [];
        }),
      );
      for (const url of wanted) {
        if (stopped) return;
        // One that can't be had, or doesn't fit, doesn't keep the others away.
        if (!kept.has(url)) await store(url, "auto").catch(() => {});
      }
    })
    .catch(() => {});
  return running;
}
