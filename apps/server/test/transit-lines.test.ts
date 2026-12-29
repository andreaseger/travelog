import { describe, expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { fakeTransitLines } from "../src/integrations/fakes.ts";
import { createOverpass } from "../src/integrations/overpass.ts";
import {
  boxAround,
  mergeLines,
  strictColour,
  type RouteRelation,
} from "../src/integrations/transit-lines.ts";
import type { TransitLine, TransitLinesProvider } from "../src/integrations/types.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const CENTRE = { lat: 35, lng: 135 };
const box = boxAround(CENTRE, 10);
/** A way through points given in metres east and north of the centre. */
const way = (...points: [number, number][]) => ({
  type: "way",
  role: "",
  geometry: points.map(([east, north]) => ({
    lat: CENTRE.lat + north / 111_320,
    lon: CENTRE.lng + east / (111_320 * Math.cos((CENTRE.lat * Math.PI) / 180)),
  })),
});
const relation = (tags: Record<string, string>, ...members: RouteRelation["members"] & {}) => ({
  tags: { route: "subway", ref: "1", ...tags },
  members,
});

describe("Merging route relations", () => {
  test("both directions and a branch become one line, joined and with few points", () => {
    const lines = mergeLines(
      [
        relation(
          { colour: "#F00", name: "Line 1 (West => East)" },
          // Ways may be drawn in either direction, and a straight one needs only its ends.
          way([-4000, 0], [-2000, 2], [0, 0]),
          way([4000, 0], [0, 0]),
          { type: "way", role: "platform", geometry: way([0, 300], [900, 300]).geometry },
        ),
        // The way back, on the track beside it, and on to a branch.
        relation({ name: "Line 1 (East => North)" }, way([4000, 8], [1000, 8], [1000, 3000])),
      ],
      box,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ mode: "subway", ref: "1", name: "Line 1", colour: "#ff0000" });
    const [main, branch] = lines[0]!.paths;
    expect(lines[0]!.paths).toHaveLength(2);
    expect(main).toHaveLength(2);
    expect(branch).toHaveLength(2);
  });

  test("a line is cut at the box, and one outside it is left out", () => {
    const lines = mergeLines(
      [
        relation({ colour: "blue" }, way([-50_000, 0], [50_000, 0])),
        relation({ ref: "2" }, way([-50_000, 40_000], [50_000, 40_000])),
      ],
      box,
    );
    expect(lines.map((l) => l.ref)).toEqual(["1"]);
    const lngs = lines[0]!.paths.flat().map(([lng]) => lng);
    expect(Math.min(...lngs)).toBeGreaterThanOrEqual(box.west - 0.0001);
    expect(Math.max(...lngs)).toBeLessThanOrEqual(box.east + 0.0001);
    expect(Math.max(...lngs) - Math.min(...lngs)).toBeCloseTo(box.east - box.west, 2);
  });

  test("two networks with a line 1 stay apart by their colour", () => {
    const lines = mergeLines(
      [
        relation({ colour: "#ff0000" }, way([0, 0], [4000, 0])),
        relation({ colour: "#0000ff" }, way([0, 2000], [4000, 2000])),
      ],
      box,
    );
    expect(new Set(lines.map((l) => l.colour))).toEqual(new Set(["#0000ff", "#ff0000"]));
  });

  test("only hex codes and CSS names are colours", () => {
    expect(["#0A7", "#A9CC51", "Red", " navy "].map(strictColour)).toEqual([
      "#00aa77",
      "#a9cc51",
      "#ff0000",
      "#000080",
    ]);
    for (const bad of [undefined, "", "#12", "red;blue", "url(x)", "rgb(1,2,3)", "transparent", "notacolour"])
      expect(strictColour(bad)).toBeNull();
  });
});

describe("Overpass adapter", () => {
  const failure = (provider: TransitLinesProvider) =>
    provider.linesAround(CENTRE).then(
      () => "",
      (err: Error) => err.message,
    );
  const answering = (...answers: { status?: number; json: unknown }[]) => {
    const sent: { url: string; headers: Record<string, string>; query: string }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent.push({
        url,
        headers: init.headers as Record<string, string>,
        query: new URLSearchParams(init.body as string).get("data")!,
      });
      const { status = 200, json } = answers[sent.length - 1]!;
      return new Response(JSON.stringify(json), { status });
    }) as unknown as typeof fetch;
    return { sent, provider: createOverpass("test/1.0", fetchFn, 0) };
  };

  test("asks for the lines in a box, and after a refusal asks the other server, then leaves both alone", async () => {
    const { sent, provider } = answering(
      { json: { elements: [relation({ colour: "#ff0000" }, way([0, 0], [4000, 0]))] } },
      { status: 504, json: {} },
      { json: { elements: [] } },
      { status: 429, json: {} },
    );
    expect(await provider.linesAround(CENTRE)).toHaveLength(1);
    expect(sent[0]!.headers["user-agent"]).toBe("test/1.0");
    expect(sent[0]!.query).toContain("subway|light_rail|monorail|tram");
    expect(sent[0]!.query).toMatch(/out geom\(34\.8\d+,134\.8\d+,35\.1\d+,135\.\d+\)/);
    expect(await provider.linesAround(CENTRE)).toEqual([]);
    expect(await failure(provider)).toContain("429");
    expect(await failure(provider)).toContain("left alone");
    const [first, other] = [sent[0]!.url, sent[2]!.url];
    expect(other).not.toBe(first);
    expect(sent.map((s) => s.url)).toEqual([first, first, other, other]);
  });

  test("an answer cut short is a failure, not a city without lines", async () => {
    const cutShort = {
      json: { elements: [], remark: 'runtime error: Query timed out in "query" at line 1' },
    };
    const { provider } = answering(cutShort, cutShort);
    expect(await failure(provider)).toContain("timed out");
  });
});

describe("Lines of a Destination", () => {
  const LINE: TransitLine = {
    mode: "subway",
    ref: "2",
    name: "Line 2",
    colour: "#00a23f",
    paths: [
      [
        [126.9, 37.5],
        [127, 37.6],
      ],
    ],
  };
  const setup = async (provider: ReturnType<typeof fakeTransitLines>) => {
    const f = await routeFixture({ transit: provider });
    const { stops } = (await f.call(OWNER, "GET", f.base)).body;
    const path = `${f.base}/destinations/${stops[0].destinationId}/transit-lines`;
    return { ...f, path, get: (user = OWNER) => f.call(user, "GET", path) };
  };

  test("fetched once for the city, from the position in the database, also when there are none", async () => {
    for (const lines of [[LINE], []]) {
      const provider = fakeTransitLines(lines);
      const f = await setup(provider);
      const answers = await Promise.all([f.get(), f.get()]);
      for (const { status, body } of [...answers, await f.get()]) {
        expect(status).toBe(200);
        expect(body).toEqual({ lines });
      }
      expect(provider.calls).toEqual([{ lat: 37.57, lng: 126.98 }]);
      expect((await f.get("stranger")).status).toBe(404);
      expect((await f.app.request(`/api${f.path}`)).status).toBe(401);
    }
  });

  test("an old copy is served and renewed behind it, and stays when that fails", async () => {
    const provider = fakeTransitLines([LINE]);
    const f = await setup(provider);
    await f.get();
    const age = () => f.db.update(schema.transitCache).set({ fetchedAt: "2026-01-01T00:00:00.000Z" }).run();

    age();
    provider.failing = true;
    expect((await f.get()).body.lines).toEqual([LINE]);
    await Bun.sleep(0);
    expect((await f.get()).body.lines).toEqual([LINE]);

    provider.failing = false;
    await f.get();
    await Bun.sleep(0);
    expect(f.db.select().from(schema.transitCache).get()!.fetchedAt > "2026-01-01T00:00:00.000Z").toBe(true);
  });

  test("a failure without a copy says so, and the next request tries again", async () => {
    const provider = fakeTransitLines([LINE]);
    provider.failing = true;
    const f = await setup(provider);
    expect((await f.get()).status).toBe(502);
    provider.failing = false;
    expect((await f.get()).body.lines).toEqual([LINE]);
  });
});
