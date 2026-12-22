import { useEffect, useState } from "react";
import { useAutocomplete, usePlacesEnabled } from "../../data/places.ts";
import type { LatLng } from "../../map/index.ts";

export function isWebLink(text: string) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Searching places as you type, biased to `near`: open data first, Google when it is asked for. A
 * pasted link is recognised and not searched. `active` pauses the search, e.g. once one is picked.
 */
export function usePlaceSearch(near: LatLng | null, { start = "", active = true } = {}) {
  const places = usePlacesEnabled();
  const [text, setText] = useState(start);
  const [typed, setTyped] = useState(start.trim());
  // One Autocomplete session per search: from the first keystroke to the pick.
  const [session, setSession] = useState(() => crypto.randomUUID());
  // The search for which the person asked Google instead; typing on starts afresh.
  const [googleFor, setGoogleFor] = useState<string | null>(null);
  const trimmed = text.trim();
  const link = isWebLink(trimmed) ? trimmed : null;

  useEffect(() => {
    const timer = setTimeout(() => setTyped(trimmed), 250);
    return () => clearTimeout(timer);
  }, [trimmed]);
  const enabled = places.enabled && !link && active;
  const suggestions = useAutocomplete(typed, session, near, enabled, googleFor === typed ? "google" : "auto");

  return {
    places,
    text,
    setText,
    /** What was last searched for: `text` after a pause in typing. */
    typed,
    session,
    /** A place was picked, which ends the session. */
    endSession: () => setSession(crypto.randomUUID()),
    link,
    suggestions,
    /** An answer for what is typed now is still to come. */
    searching: enabled && trimmed.length >= 2 && (typed !== trimmed || suggestions.isFetching),
    canAskGoogle:
      places.google && enabled && typed.length >= 3 && suggestions.isSuccess && googleFor !== typed,
    askGoogle: () => setGoogleFor(typed),
  };
}
