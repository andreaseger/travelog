import { distanceMeters, fold } from "@travelog/domain/rules";
import { resolveLinkWithSearch } from "./maps-link.ts";
import {
  IntegrationError,
  isRefusal,
  REFUSAL_PAUSE_MS,
  type LatLng,
  type PlaceProvider,
  type PlaceRef,
  type PlaceSource,
  type PlaceSuggestion,
  type SearchOptions,
} from "./types.ts";

// One place search over several sources (ADR 0005). Open data answers first; Google is asked only
// when that has no good match, or when the person asks for it. The rest of the app sees a single
// PlaceProvider and tells sources apart only by the ref's prefix.

/** Google is asked from this many letters on: shorter ones would spend its quota on noise. */
const GOOGLE_MIN_LENGTH = 3;
/** A match this far from where we look is another place with the same name. */
const NEAR_M = 60_000;

type Named = { name: string; location?: LatLng | null };

/** Does one of these have every word typed (the last may be unfinished), close enough by? */
export function hasGoodMatch(query: string, found: readonly Named[], near?: LatLng): boolean {
  const typed = fold(query).split(" ").filter(Boolean);
  if (!typed.length) return false;
  return found.some(({ name, location }) => {
    if (near && location && distanceMeters(near, location) > NEAR_M) return false;
    const whole = fold(name);
    // Scripts without spaces (大阪城) match anywhere in the name.
    return typed.every((word) =>
      /^[\p{Script=Latin}\p{N}]+$/u.test(word)
        ? whole.split(" ").some((w) => w.startsWith(word))
        : whole.includes(word),
    );
  });
}

export function stackPlaces(
  open: PlaceProvider,
  google: PlaceProvider | null,
  fetchFn: typeof fetch = fetch,
): PlaceProvider {
  let pausedUntil = 0;
  /** Google's answer, or an error that also pauses it when it refuses (quota used up, key revoked). */
  const askGoogle = async <T>(ask: (g: PlaceProvider) => Promise<T>): Promise<T> => {
    if (!google) throw new IntegrationError("Google place search is not configured", 503);
    if (Date.now() < pausedUntil) throw new IntegrationError("Google isn't answering for now", 502, 429);
    try {
      return await ask(google);
    } catch (err) {
      if (isRefusal(err)) pausedUntil = Date.now() + REFUSAL_PAUSE_MS;
      throw err;
    }
  };

  /** Open data first, then Google when that isn't enough. One source failing leaves the other's answer. */
  async function both<T>(
    query: string,
    near: LatLng | undefined,
    source: PlaceSource,
    options: SearchOptions | undefined,
    ask: (p: PlaceProvider, options?: SearchOptions) => Promise<T[]>,
    named: (item: T) => Named,
  ): Promise<T[]> {
    if (source === "google") return askGoogle(ask);
    const askable = !!google && query.trim().length >= GOOGLE_MIN_LENGTH;
    const fallback = askable && Date.now() >= pausedUntil;
    let found: T[] = [];
    let failure: unknown;
    try {
      found = await ask(open, fallback ? { ...options, fallback } : options);
    } catch (err) {
      failure = err;
      console.error(`Open place search: ${(err as Error).message}`);
    }
    if (askable && !hasGoodMatch(query, found.map(named), near)) {
      try {
        const more = await askGoogle(ask);
        const names = new Set(more.map((m) => fold(named(m).name)));
        // Google was asked because the open results didn't fit, so its results come first.
        return [...more, ...found.filter((f) => !names.has(fold(named(f).name)))].slice(0, 10);
      } catch (err) {
        console.error(`Google place search: ${(err as Error).message}`);
        failure ??= found.length ? undefined : err;
      }
    }
    if (failure && !found.length) throw failure;
    return found;
  }

  const ownerOf = (ref: PlaceRef): PlaceProvider => {
    if (open.owns(ref)) return open;
    if (google?.owns(ref)) return google;
    throw new IntegrationError(`No place source for ${ref}`, 503);
  };
  const lookup = <T>(ref: PlaceRef, ask: (p: PlaceProvider) => Promise<T>) => {
    const owner = ownerOf(ref);
    return owner === google ? askGoogle(ask) : ask(owner);
  };
  const search = (query: string, near?: LatLng, options?: SearchOptions) =>
    both(
      query,
      near,
      "auto",
      options,
      (p, options) => p.search(query, near, options),
      (p) => p,
    );

  return {
    owns: (ref) => open.owns(ref) || !!google?.owns(ref),
    search,
    autocomplete: (input, session, near, kind = "any", source = "auto", options) =>
      both(
        input,
        near,
        source,
        options,
        (p, options) => p.autocomplete(input, session, near, kind, source, options),
        (s: PlaceSuggestion) => ({ name: s.mainText, location: s.location }),
      ),
    details: (ref, options) => lookup(ref, (p) => p.details(ref, options)),
    basics: (ref, options) => lookup(ref, (p) => p.basics(ref, options)),
    area: (ref, options) => lookup(ref, (p) => p.area(ref, options)),
    coordinates: (ref, options) => lookup(ref, (p) => p.coordinates(ref, options)),
    resolveLink: (url, options) => resolveLinkWithSearch(url, fetchFn, search, options),
  };
}
