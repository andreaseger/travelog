import { expect, test } from "bun:test";
import { loadConfig } from "../src/config.ts";
import { fetchJson } from "../src/integrations/http.ts";
import { createIntegrations } from "../src/integrations/index.ts";
import { createPhoton } from "../src/integrations/photon.ts";
import type { SearchOptions } from "../src/integrations/types.ts";

const NGINX =
  "<html>\r\n<head><title>503 Service Temporarily Unavailable</title></head><body>nginx</body></html>";
const refuse = (status = 503, headers = {}) => new Response(NGINX, { status, headers });
const AGENT = { patient: true };

/** Time that only passes when everybody waits for it. */
function fakeClock() {
  let now = 1_000_000;
  const waiting: { at: number; wake: () => void }[] = [];
  return {
    now: () => now,
    sleep: (ms: number) => new Promise<void>((wake) => void waiting.push({ at: now + ms, wake })),
    skip: (ms: number) => void (now += ms),
    /** Lets time pass until this is settled. */
    async until<T>(promise: Promise<T>): Promise<T> {
      let settled = false;
      const done = () => void (settled = true);
      promise.then(done, done);
      for (;;) {
        await new Promise((resolve) => setImmediate(resolve));
        if (settled) return promise;
        waiting.sort((a, b) => a.at - b.at);
        const next = waiting.shift();
        if (next) {
          now = Math.max(now, next.at);
          next.wake();
        }
      }
    },
  };
}

/** A Photon with the real pace that refuses when `refusal` has an answer for that request. */
function setup(
  refusal: (request: number, startsAt: number[]) => Response | false,
  url?: string,
  answersAfterMs = 0,
) {
  const clock = fakeClock();
  const begin = clock.now();
  /** When each request came, in ms from the start, and what for. */
  const starts: number[] = [];
  const queries: string[] = [];
  const fetchFn = (async (asked: string) => {
    const q = new URL(asked).searchParams.get("q")!;
    starts.push(clock.now() - begin);
    queries.push(q);
    const answer = refusal(starts.length, starts) || Response.json({ q });
    if (answersAfterMs) await clock.sleep(answersAfterMs);
    return answer;
  }) as unknown as typeof fetch;
  const photon = createPhoton<{ q: string }>("Test", fetchFn, url, undefined, clock);
  const search = async (q: string, options?: SearchOptions) =>
    (await photon(new URLSearchParams({ q }), options)).q;
  const problem = (q: string, options?: SearchOptions) =>
    clock.until(
      search(q, options).then(
        () => "none",
        (err: Error) => err.message,
      ),
    );
  return { clock, starts, queries, search, problem };
}

test("an agent's nine searches at once all get their answer from a server that refuses bursts", async () => {
  const f = setup((_, starts) => starts.filter((at) => at > starts.at(-1)! - 900).length > 1 && refuse());
  const names = Array.from({ length: 9 }, (_, i) => `place ${i}`);
  expect(await f.clock.until(Promise.all(names.map((name) => f.search(name, AGENT))))).toEqual(names);
  expect(f.starts).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000]);
});

test("a refused search is tried again after a pause, which doubles", async () => {
  const f = setup((request) => request <= 2 && refuse());
  expect(await f.clock.until(f.search("temple", AGENT))).toBe("temple");
  expect(f.starts).toEqual([0, 1000, 3000]);
});

test("searches under way together that are refused lengthen the pause only once", async () => {
  const f = setup((request) => request <= 2 && refuse(), undefined, 1200);
  expect(await f.clock.until(Promise.all([f.search("a", AGENT), f.search("b", AGENT)]))).toEqual(["a", "b"]);
  expect(f.starts).toEqual([0, 1000, 2200, 3200]);
});

test("someone typing goes ahead of an agent's queue", async () => {
  const f = setup(() => false);
  const agent = Promise.all(["a", "b", "c"].map((q) => f.search(q, AGENT)));
  const typed = f.search("typed");
  await f.clock.until(Promise.all([agent, typed]));
  expect(f.queries.indexOf("typed")).toBeLessThan(2);
});

test("a server that keeps refusing is left alone, and the reason says how long", async () => {
  const f = setup(() => refuse());
  expect(await f.problem("temple")).toBe(
    "The OpenStreetMap place search (Photon) is busy. Try again in a few seconds.",
  );
  expect(f.starts).toEqual([0, 1000]);
  expect(await f.problem("tower", AGENT)).toMatch(/Try again in a minute, one search at a time\.$/);
  const asked = f.starts.length;
  expect(await f.problem("museum")).toMatch(/busy/);
  expect(f.starts).toHaveLength(asked);
});

test("a ban is not answered with more requests, and no wait is longer than five minutes", async () => {
  const day = { "retry-after": "86400" };
  for (const refusal of [refuse(403), refuse(503, day)]) {
    const f = setup((request) => request === 1 && refusal);
    expect(await f.problem("temple", AGENT)).toMatch(/Try again in 5 minutes/);
    expect(await f.problem("temple", AGENT)).toMatch(/Try again in 5 minutes/);
    expect(f.starts).toEqual([0]);
    f.clock.skip(5 * 60_000);
    expect(await f.clock.until(f.search("temple"))).toBe("temple");
  }
});

test("with another source to ask, a refusal is told at once", async () => {
  const f = setup(() => refuse());
  const options = { ...AGENT, fallback: true };
  expect(await f.problem("temple", options)).toMatch(/busy/);
  expect(await f.problem("tower", options)).toMatch(/busy/);
  expect(f.starts).toEqual([0]);
});

test("the same search is asked once an hour; a failure isn't kept", async () => {
  const f = setup((request) => request === 1 && refuse(403));
  expect(await f.problem("temple")).toMatch(/busy/);
  f.clock.skip(5 * 60_000);
  await f.clock.until(Promise.all([f.search("temple"), f.search("temple")]));
  await f.clock.until(f.search("temple", AGENT));
  expect(f.queries).toHaveLength(2);
  f.clock.skip(60 * 60_000);
  await f.clock.until(f.search("temple"));
  expect(f.queries).toHaveLength(3);
});

test("a Photon of one's own is asked without gaps and again soon after it was down", async () => {
  const f = setup((request) => request <= 8 && refuse(502), "http://photon:2322");
  while (f.starts.length < 8) {
    await f.problem("temple");
    f.clock.skip(5000);
  }
  expect(await f.clock.until(Promise.all(["a", "b"].map((q) => f.search(q, AGENT))))).toEqual(["a", "b"]);
  expect(f.starts.at(-1)).toBe(f.starts.at(-2)!);
});

test("PHOTON_URL sends searches to a Photon of one's own", async () => {
  const sent: string[] = [];
  const fetchFn = (async (url: string) => {
    sent.push(url);
    return Response.json({ features: [] });
  }) as unknown as typeof fetch;
  const { places } = createIntegrations(loadConfig({ PHOTON_URL: "http://photon:2322/" }), fetchFn);
  await places!.search("temple");
  expect(sent.map((url) => url.split("?")[0])).toEqual(["http://photon:2322/api/"]);
});

test("a service's failure is told in its own words without markup, also when it breaks off", async () => {
  const from = (answer: () => Response) =>
    fetchJson((async () => answer()) as unknown as typeof fetch, "Overpass", "http://x").catch(
      (err: Error) => err.message,
    );
  const page =
    '<?xml version="1.0"?><html><head><title>x</title></head><body><p><strong>Error</strong>: line 1: parse error</p></body></html>';
  expect(await from(() => new Response(page, { status: 400 }))).toBe(
    "Overpass answered 400: Error : line 1: parse error",
  );
  const broken = () =>
    new Response(new ReadableStream({ start: (c) => c.error(new Error("connection lost")) }));
  expect(await from(broken)).toBe("Overpass is unreachable: connection lost");
});
