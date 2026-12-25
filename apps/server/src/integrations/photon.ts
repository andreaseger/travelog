import { fetchJson } from "./http.ts";
import { IntegrationError, type SearchOptions } from "./types.ts";

// How we ask Photon. The public server throttles whoever asks for too much ("please be fair -
// extensive usage will be throttled") without saying where that starts, by answering 503, and bans
// who goes on. So searches start a moment apart, a refusal quiets all of them for a while, and an
// answer is kept as long as the server lets us.

export const PUBLIC_PHOTON = "https://photon.komoot.io";

/** As long as Photon's own Cache-Control says. */
const KEEP_MS = 60 * 60_000;
const MOST_KEPT = 500;
/** A gateway's ways to say "not now". */
const BUSY = new Set([429, 502, 503, 504]);

export type PhotonPace = {
  /** Between two searches while someone types: about the pause in typing before the app asks. */
  typingGapMs: number;
  /** Before a search that may wait, so an agent's burst goes out one by one. */
  patientGapMs: number;
  /** How long a search may wait for its turn, tries included, before it fails. */
  typingWaitMs: number;
  patientWaitMs: number;
  /** The quiet after a refusal; doubles with each further one, or as long as the server asks. */
  firstPauseMs: number;
  /** Never quiet for longer than this, whatever the server asks; a 403 (banned) gets all of it. */
  longestPauseMs: number;
};

const FAIR: PhotonPace = {
  typingGapMs: 250,
  patientGapMs: 1000,
  typingWaitMs: 1500,
  // MCP clients commonly give up on a call after a minute.
  patientWaitMs: 30_000,
  firstPauseMs: 1000,
  longestPauseMs: 5 * 60_000,
};
/** A Photon of one's own needs no gaps, and is asked again soon after it was down. */
const OWN: PhotonPace = { ...FAIR, typingGapMs: 0, patientGapMs: 0, longestPauseMs: 5000 };

export type Clock = { now: () => number; sleep: (ms: number) => Promise<unknown> };
const REAL_CLOCK: Clock = { now: () => Date.now(), sleep: (ms) => Bun.sleep(ms) };

const inWords = (ms: number) =>
  ms <= 10_000 ? "in a few seconds" : ms <= 60_000 ? "in a minute" : `in ${Math.ceil(ms / 60_000)} minutes`;

const busy = (waitMs: number, patient: boolean) =>
  new IntegrationError(
    `The OpenStreetMap place search (Photon) is busy. Try again ${inWords(waitMs)}${patient ? ", one search at a time" : ""}.`,
    502,
    503,
  );

/** Asks Photon with these parameters; the same search is answered from memory for an hour. */
export function createPhoton<T>(
  userAgent: string,
  fetchFn: typeof fetch,
  url: string = PUBLIC_PHOTON,
  pace: PhotonPace = url === PUBLIC_PHOTON ? FAIR : OWN,
  clock: Clock = REAL_CLOCK,
) {
  const kept = new Map<string, { at: number; answer: T }>();
  const running = new Map<string, Promise<T>>();
  let lastStart = Number.NEGATIVE_INFINITY;
  let pausedUntil = 0;
  /** Pauses so far, and how many of them without an answer since. */
  let pauses = 0;
  let refusals = 0;
  let patientOnes: Promise<unknown> = Promise.resolve();

  /** Waits until a search may start, or fails when that is after the deadline. */
  async function turn(patient: boolean, fallback: boolean, deadline: number) {
    const gapMs = patient ? pace.patientGapMs : pace.typingGapMs;
    for (;;) {
      const now = clock.now();
      const at = Math.max(now, pausedUntil, lastStart + gapMs);
      if (at > deadline || (fallback && pausedUntil > now)) throw busy(at - now, patient);
      if (at === now) {
        lastStart = now;
        return;
      }
      await clock.sleep(at - now);
    }
  }

  function pause(ms: number) {
    pauses++;
    pausedUntil = clock.now() + Math.min(pace.longestPauseMs, ms);
  }

  async function ask(params: string, patient: boolean, fallback: boolean): Promise<T> {
    const deadline = clock.now() + (patient ? pace.patientWaitMs : pace.typingWaitMs);
    for (;;) {
      if (patient) {
        const mine = patientOnes.then(() => turn(patient, fallback, deadline));
        patientOnes = mine.catch(() => {});
        await mine;
      } else await turn(patient, fallback, deadline);

      const before = pauses;
      try {
        const answer = await fetchJson<T>(fetchFn, "Photon", `${url}/api/?${params}`, {
          headers: { "user-agent": userAgent },
        });
        if (before === pauses) refusals = 0;
        return answer;
      } catch (err) {
        const status = err instanceof IntegrationError ? err.upstreamStatus : undefined;
        const banned = status === 403;
        if (!(err instanceof IntegrationError) || !(banned || BUSY.has(status ?? 0))) throw err;
        // Searches that were under way together are refused together: that counts once.
        if (before === pauses) {
          console.error(err.message);
          pause(
            banned
              ? pace.longestPauseMs
              : Math.max(pace.firstPauseMs * 2 ** refusals++, err.retryAfterMs ?? 0),
          );
        }
        if (banned) throw busy(pausedUntil - clock.now(), patient);
      }
    }
  }

  return async (
    query: URLSearchParams,
    { patient = false, fallback = false }: SearchOptions = {},
  ): Promise<T> => {
    const params = query.toString();
    const known = kept.get(params);
    if (known && clock.now() - known.at < KEEP_MS) return known.answer;
    // Someone typing doesn't join a search that may take half a minute.
    const key = `${patient}|${fallback}|${params}`;
    let search = running.get(key);
    if (!search) {
      search = ask(params, patient, fallback)
        .then((answer) => {
          kept.delete(params);
          kept.set(params, { at: clock.now(), answer });
          if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
          return answer;
        })
        .finally(() => running.delete(key));
      running.set(key, search);
    }
    return search;
  };
}
