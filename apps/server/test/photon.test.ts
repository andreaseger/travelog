import { expect, test } from "bun:test";
import { loadConfig } from "../src/config.ts";
import { createIntegrations } from "../src/integrations/index.ts";
import { createPhoton, type PhotonPace, PUBLIC_PHOTON } from "../src/integrations/photon.ts";
import { IntegrationError } from "../src/integrations/types.ts";

const PACE: PhotonPace = {
  typingGapMs: 1,
  patientGapMs: 10,
  typingWaitMs: 200,
  patientWaitMs: 1000,
  firstPauseMs: 20,
  longestPauseMs: 80,
};
const NGINX =
  "<html>\r\n<head><title>503 Service Temporarily Unavailable</title></head><body>nginx</body></html>";

/** A Photon that refuses while `refuses()` says so, as nginx does. */
function setup(refuses: (request: number, starts: number[]) => boolean, pace: Partial<PhotonPace> = {}) {
  const starts: number[] = [];
  const queries: string[] = [];
  const fetchFn = (async (url: string) => {
    starts.push(Date.now());
    const q = new URL(url).searchParams.get("q")!;
    queries.push(q);
    return refuses(starts.length, starts) ? new Response(NGINX, { status: 503 }) : Response.json({ q });
  }) as unknown as typeof fetch;
  const photon = createPhoton<{ q: string }>("Test", fetchFn, PUBLIC_PHOTON, { ...PACE, ...pace });
  const search = async (q: string, patient = false) =>
    (await photon(new URLSearchParams({ q }), { patient })).q;
  return { starts, queries, search };
}

test("an agent's nine searches at once all get their answer from a server that refuses bursts", async () => {
  // Three within 25 ms are too many.
  const f = setup((_, starts) => starts.filter((at) => at > Date.now() - 25).length > 3);
  const names = Array.from({ length: 9 }, (_, i) => `place ${i}`);
  expect(await Promise.all(names.map((name) => f.search(name, true)))).toEqual(names);
  expect(f.queries).toHaveLength(9);
});

test("a refused search is tried again after a pause that holds for the others too", async () => {
  const f = setup((request) => request === 1);
  const first = f.search("temple", true);
  await Bun.sleep(5);
  expect(await Promise.all([first, f.search("tower")])).toEqual(["temple", "tower"]);
  expect(f.starts).toHaveLength(3);
  expect(f.starts[1]! - f.starts[0]!).toBeGreaterThanOrEqual(19);
});

test("searches refused together lengthen the pause only once", async () => {
  const f = setup((request) => request <= 3, { typingGapMs: 0 });
  expect(await Promise.all(["a", "b", "c"].map((q) => f.search(q)))).toEqual(["a", "b", "c"]);
  expect(f.starts).toHaveLength(6);
});

test("someone typing goes ahead of an agent's queue", async () => {
  const f = setup(() => false, { patientGapMs: 50 });
  const agent = Promise.all(["a", "b", "c", "d"].map((q) => f.search(q, true)));
  await Bun.sleep(5);
  await f.search("typed");
  expect(f.queries).toEqual(["a", "typed"]);
  await agent;
});

test("a server that keeps refusing is soon left alone, and the reason says what to do", async () => {
  const f = setup(() => true, { typingWaitMs: 40 });
  const error = await f.search("temple").catch((err: Error) => err);
  expect(error).toBeInstanceOf(IntegrationError);
  expect((error as Error).message).toMatch(/busy\. Try again in a minute, one search at a time/);
  expect((error as Error).message).not.toContain("<");
  expect(f.starts.length).toBeLessThanOrEqual(3);
});

test("the same search is asked once: at the same time and again later; a failure isn't kept", async () => {
  const f = setup((request) => request === 1, { typingWaitMs: 5 });
  expect(f.search("temple")).rejects.toThrow("busy");
  await Bun.sleep(25);
  expect(await Promise.all([f.search("temple"), f.search("temple")])).toEqual(["temple", "temple"]);
  expect(await f.search("temple", true)).toBe("temple");
  expect(f.queries).toHaveLength(2);
});

test("PHOTON_URL sends searches to a Photon of one's own, all at once", async () => {
  const sent: string[] = [];
  const fetchFn = (async (url: string) => {
    sent.push(url);
    return Response.json({ features: [] });
  }) as unknown as typeof fetch;
  const { places } = createIntegrations(loadConfig({ PHOTON_URL: "http://photon:2322/" }), fetchFn);
  const started = Date.now();
  await Promise.all(["a", "b", "c"].map((q) => places!.search(q, undefined, { patient: true })));
  expect(Date.now() - started).toBeLessThan(900);
  expect(sent.map((url) => url.split("?")[0])).toEqual(Array(3).fill("http://photon:2322/api/"));
});
