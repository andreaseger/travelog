import type { LatLng } from "@travelog/domain/rules";
import { useEffect, useEffectEvent, useRef, useState } from "react";

const messages: Record<number, string> = {
  1: "Location is blocked for this site. Allow it in the browser's site settings.",
  2: "Your position isn't available right now.",
  3: "Finding your position took too long. Try again outdoors.",
};

/** Why this page can't ask for a position at all, or null when it can. */
const unavailable = () =>
  !window.isSecureContext
    ? "The browser only shares your position over https."
    : !("geolocation" in navigator)
      ? "This browser can't tell your position."
      : null;

/**
 * The phone's own position while the screen is open. It is asked for on `start` (a tap), or right
 * away when it was allowed before; it stays on the device. Without `wanted` the phone isn't asked.
 */
export function useMyLocation(wanted: boolean, onProblem: (message: string) => void) {
  const [on, setOn] = useState(false);
  const [position, setPosition] = useState<LatLng | null>(null);
  const [failed, setFailed] = useState(false);
  // Said once per tap: a phone indoors would repeat it every few seconds.
  const told = useRef(false);
  const tell = useEffectEvent((message: string) => {
    if (!told.current) onProblem(message);
    told.current = true;
  });

  useEffect(() => {
    if (unavailable() || !navigator.permissions) return;
    let gone = false;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((permission) => {
        if (!gone && permission.state === "granted") setOn(true);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    if (!on || !wanted) return;
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setFailed(false);
        setPosition({ lat: coords.latitude, lng: coords.longitude });
      },
      (failure) => {
        setFailed(true);
        tell(messages[failure.code] ?? messages[2]!);
        if (failure.code === failure.PERMISSION_DENIED) setOn(false);
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [on, wanted]);

  return {
    position,
    /** Asked for, but nothing yet. */
    searching: on && !position && !failed,
    start: () => {
      const reason = unavailable();
      if (reason) return onProblem(reason);
      told.current = false;
      setFailed(false);
      setOn(true);
    },
  };
}
