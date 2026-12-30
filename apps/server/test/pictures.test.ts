import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { fakePictures } from "../src/integrations/fakes.ts";
import type { PictureProvider } from "../src/integrations/types.ts";
import { createUnsplash } from "../src/integrations/unsplash.ts";
import { makeApp } from "./helpers.ts";

// Pictures from Unsplash (ADR 0011): people pick them, and a day and a Trip borrow what they have none of.

const ME = "ana";

async function setup(pictures: PictureProvider | null = fakePictures("http://localhost:3000")) {
  const t = makeApp({}, {}, { pictures });
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await t.call(ME, method, path, body);
    if (res.status >= 400) throw Object.assign(new Error(res.body.error), { status: res.status });
    return res.body;
  };
  const { id } = await api("POST", "/trips", {
    name: "Spring",
    startDate: "2090-04-01",
    endDate: "2090-04-09",
  });
  const trip = `/trips/${id}`;
  const stop = async (name: string, lat: number, lng: number, arriveDate: string, departDate: string) => {
    const d = await api("POST", `${trip}/destinations`, { name, timeZone: "Asia/Tokyo", lat, lng });
    const { id } = await api("POST", `${trip}/stops`, { destinationId: d.id, arriveDate, departDate });
    return { stop: id as string, destination: d.id as string };
  };
  const osaka = await stop("Osaka", 34.6937, 135.5023, "2090-04-01", "2090-04-05");
  const kyoto = await stop("Kyoto", 35.0116, 135.7681, "2090-04-05", "2090-04-09");
  const visit = async (name: string, date: string) => {
    const idea = await api("POST", `${trip}/ideas`, { name, lat: 34.69, lng: 135.5 });
    const entry = await api("POST", `${trip}/days/${date}/entries`, { kind: "visit", ideaId: idea.id });
    return { idea: idea.id as string, entry: entry.id as string };
  };
  const pick = (what: object, photoId: string | null) => api("PUT", `${trip}/picture`, { ...what, photoId });
  /** What shows, in short: "osaka-castle from Old Castle". */
  const short = (p: { id: string; from: string | null } | null) =>
    p && (p.from ? `${p.id} from ${p.from}` : p.id);
  const day = async (date: string) =>
    short((await api("GET", trip)).days.find((d: { date: string }) => d.date === date).picture);
  return { ...t, api, trip, osaka, kyoto, visit, pick, short, day };
}

test("a Trip borrows the picture of its first Stop with one until it has its own", async () => {
  const { api, trip, pick, short, kyoto, osaka } = await setup();
  const shown = async () => {
    const [listed] = await api("GET", "/trips");
    const { trip: opened } = await api("GET", trip);
    expect(listed.picture).toEqual(opened.picture);
    return short(opened.picture);
  };
  expect(await shown()).toBeNull();
  await pick({ of: "destination", id: kyoto.destination }, "kyoto-gates");
  expect(await shown()).toBe("kyoto-gates from Kyoto");
  await pick({ of: "destination", id: osaka.destination }, "osaka-canal");
  expect(await shown()).toBe("osaka-canal from Osaka");
  await pick({ of: "trip" }, "seoul-palace");
  expect(await shown()).toBe("seoul-palace");
  await pick({ of: "trip" }, null);
  expect(await shown()).toBe("osaka-canal from Osaka");
});

test("a day borrows from its first Visit with a picture that isn't skipped", async () => {
  const { api, trip, pick, visit, day } = await setup();
  const date = "2090-04-02";
  await visit("Noodles", date);
  const castle = await visit("Old Castle", date);
  const canal = await visit("Canal", date);
  await pick({ of: "idea", id: castle.idea }, "osaka-castle");
  await pick({ of: "idea", id: canal.idea }, "osaka-canal");
  expect(await day(date)).toBe("osaka-castle from Old Castle");
  await api("PATCH", `${trip}/entries/${castle.entry}`, { status: "skipped" });
  expect(await day(date)).toBe("osaka-canal from Canal");
  await pick({ of: "day", date }, "seoul-palace");
  expect(await day(date)).toBe("seoul-palace");
  await pick({ of: "day", date }, null);
  expect(await day(date)).toBe("osaka-canal from Canal");
  expect(await day("2090-04-03")).toBeNull();
});

test("a day's own picture moves with its plan, like its title", async () => {
  const { api, trip, pick, day } = await setup();
  await pick({ of: "day", date: "2090-04-06" }, "kyoto-gates");
  await api("PATCH", trip, { startDate: "2090-04-02", endDate: "2090-04-10", moveEverything: true });
  expect(await day("2090-04-06")).toBeNull();
  expect(await day("2090-04-07")).toBe("kyoto-gates");
});

test("an Idea's picture is on every Trip and under All Ideas", async () => {
  const { api, trip, visit, pick } = await setup();
  const { idea } = await visit("Old Castle", "2090-04-02");
  await pick({ of: "idea", id: idea }, "osaka-castle");
  const [everywhere] = await api("GET", "/ideas");
  expect(everywhere.picture.id).toBe("osaka-castle");
  await api("PUT", `/ideas/${everywhere.id}/picture`, { photoId: "osaka-canal" });
  const [onTrip] = await api("GET", `${trip}/ideas`);
  expect(onTrip.picture).toMatchObject({ id: "osaka-canal", photographer: "Mina Example" });
  const { items } = await api("GET", `${trip}/days/2090-04-02`);
  expect(items.find((i: { kind: string }) => i.kind === "visit").entry.idea.picture.id).toBe("osaka-canal");
  await api("PUT", `/ideas/${everywhere.id}/picture`, { photoId: null });
  expect((await api("GET", "/ideas"))[0].picture).toBeNull();
});

test("a Share link shows the pictures with their credit", async () => {
  const { app, api, trip, pick, osaka, visit } = await setup();
  await pick({ of: "destination", id: osaka.destination }, "osaka-canal");
  const { idea } = await visit("Old Castle", "2090-04-02");
  await pick({ of: "idea", id: idea }, "osaka-castle");
  const { shareToken } = await api("POST", `${trip}/sharing/link`);
  const get = async (path: string) => (await app.request(`/api/share/${shareToken}${path}`)).json();
  const shared: any = await get("");
  expect(shared.trip.picture).toMatchObject({
    id: "osaka-canal",
    from: "Osaka",
    photographer: "Mina Example",
  });
  expect(shared.destinations.flatMap((d: any) => d.picture?.id ?? [])).toEqual(["osaka-canal"]);
  expect(shared.days[1].picture).toMatchObject({ id: "osaka-castle", from: "Old Castle" });
  const { items }: any = await get("/days/2090-04-02");
  expect(items.find((i: any) => i.kind === "visit").entry.idea.picture.id).toBe("osaka-castle");
});

test("only photos of Unsplash can be picked, and only by a member", async () => {
  const { call, trip, db } = await setup();
  const put = (user: string, body: object) => call(user, "PUT", `${trip}/picture`, { of: "trip", ...body });
  expect((await put(ME, { photoId: "no-such-photo" })).status).toBe(404);
  expect((await put(ME, { photoId: "https://example.com/a.jpg" })).status).toBe(400);
  expect((await put("eve", { photoId: "osaka-canal" })).status).toBe(404);
  expect(
    (await call(ME, "PUT", `${trip}/picture`, { of: "day", date: "2091-01-01", photoId: null })).status,
  ).toBe(404);
  expect(db.select().from(schema.trip).get()!.picture).toBeNull();
});

test("without a key there is nothing to pick from", async () => {
  const { call, api } = await setup(null);
  expect((await api("GET", "/config")).picturesEnabled).toBe(false);
  expect((await call(ME, "GET", "/pictures?q=Osaka")).status).toBe(503);
});

const photo = (id: string, extra: object = {}) => ({
  id,
  color: "#aabbcc",
  alt_description: "a canal at night",
  urls: { raw: `https://images.unsplash.com/${id}?ixid=abc` },
  links: {
    html: `https://unsplash.com/photos/${id}`,
    download_location: `https://api.unsplash.com/photos/${id}/download?ixid=abc`,
  },
  user: { name: "Mina Example", links: { html: "https://unsplash.com/@mina" } },
  ...extra,
});

function unsplash(answer: (url: URL) => Response) {
  const asked: string[] = [];
  const provider = createUnsplash("the-key", (async (input: string, init: RequestInit) => {
    expect(new Headers(init.headers).get("authorization")).toBe("Client-ID the-key");
    const url = new URL(input);
    asked.push(url.pathname + (url.searchParams.get("query") ?? ""));
    return answer(url);
  }) as unknown as typeof fetch);
  return { asked, provider };
}

test("Unsplash is asked once per search, told of a pick, and the key stays on the server", async () => {
  const { asked, provider } = unsplash(() =>
    Response.json({ results: [photo("one"), photo("paid", { premium: true })] }),
  );
  const { api, trip, pick } = await setup(provider);
  const found = await api("GET", "/pictures?q=Osaka");
  await api("GET", "/pictures?q=%20osaka%20");
  expect(found).toEqual([
    {
      id: "one",
      url: "https://images.unsplash.com/one?ixid=abc",
      page: "https://unsplash.com/photos/one",
      color: "#aabbcc",
      alt: "a canal at night",
      photographer: "Mina Example",
      photographerUrl: "https://unsplash.com/@mina",
    },
  ]);
  await pick({ of: "trip" }, "one");
  expect(asked).toEqual(["/search/photosOsaka", "/photos/one/download"]);
  expect((await api("GET", trip)).trip.picture).toEqual({ ...found[0], from: null });
});

test("a used-up quota is said in words and asked again later", async () => {
  let full = true;
  const { provider } = unsplash(() =>
    full ? new Response("Rate Limit Exceeded", { status: 403 }) : Response.json({ results: [photo("one")] }),
  );
  const { call } = await setup(provider);
  const refused = await call(ME, "GET", "/pictures?q=Osaka");
  expect([refused.status, refused.body.error]).toEqual([
    503,
    "Unsplash has no more searches for now. Try again in an hour.",
  ]);
  full = false;
  expect((await call(ME, "GET", "/pictures?q=Osaka")).body).toHaveLength(1);
});
