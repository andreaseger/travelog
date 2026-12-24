import { useEffect, useState } from "react";

const MINUTE = 60_000;

/** Renders again with every minute that begins, so "Open until 17:00" and today don't stand still. */
export function useMinute(): void {
  const [, setMinute] = useState(() => Math.floor(Date.now() / MINUTE));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      setMinute(Math.floor(Date.now() / MINUTE));
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE) + 20);
    };
    tick();
    // A phone in the pocket stops its timers.
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
}
