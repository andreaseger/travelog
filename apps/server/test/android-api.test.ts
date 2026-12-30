import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { API } from "../src/api-version.ts";
import { seedDemoTrip } from "../src/demo.ts";
import {
  E2E_GUIDES,
  E2E_PLACES,
  E2E_TRANSIT_LINES,
  fakeGuides,
  fakePaperless,
  fakePictures,
  fakePlaces,
  fakeTransitLines,
} from "../src/integrations/fakes.ts";
import { makeApp } from "./helpers.ts";

// The Android app is released on its own (ADR 0009), so an older one must keep working with this server.
// android-api/*.json holds examples of the answers with exactly the fields the app reads, and the requests it
// sends; the app's own tests read the same files. When one of these tests fails, the change breaks the app
// that is installed: keep the old field, or raise API.current and, once no app needs it, API.oldest.

const fixture = (name: string) => Bun.file(new URL(`android-api/${name}.json`, import.meta.url)).json();

type Shapes = Map<string, Set<string>>;

/** Which types are found at each path: `items[].stay.lat` → number, null. */
function shapesOf(value: unknown, path = "", shapes: Shapes = new Map()): Shapes {
  const add = (at: string, type: string) => shapes.set(at, (shapes.get(at) ?? new Set()).add(type));
  if (Array.isArray(value)) {
    add(path, "array");
    for (const item of value) shapesOf(item, `${path}[]`, shapes);
  } else if (value !== null && typeof value === "object") {
    add(path, "object");
    for (const [key, item] of Object.entries(value)) shapesOf(item, `${path}.${key}`, shapes);
  } else if (typeof value === "number") {
    add(path, Number.isInteger(value) ? "integer" : "number");
  } else {
    add(path, value === null ? "null" : typeof value);
  }
  return shapes;
}

/** What an app that knows only `known` would trip over in `answers`. */
function breaks(known: unknown, answers: unknown): string[] {
  const actual = shapesOf(answers);
  const found: string[] = [];
  for (const [path, types] of shapesOf(known)) {
    const now = actual.get(path);
    if (!now) {
      // Fine when the answers have no example of what it belongs to.
      const parent = path.replace(/(\.\w+|\[\])$/, "");
      if (!path.endsWith("[]") && actual.get(parent)?.has("object")) found.push(`${path} is gone`);
      continue;
    }
    for (const type of now) {
      if (!types.has(type) && !(type === "integer" && types.has("number")))
        found.push(`${path} can be ${type}`);
    }
  }
  return found;
}

function demo() {
  const release = { version: "2026.12.1", assetId: 1, size: 3, sha256: "ab".repeat(32) };
  const appReleases = { newest: async () => release, download: async () => new Blob(["apk"]).stream() };
  const places = fakePlaces([
    ...E2E_PLACES,
    {
      ref: "google:pingyao",
      name: "Pingyao",
      localNames: { "zh-CN": "平遥县" },
      address: "Jinzhong, Shanxi, China",
      countryCode: "CN",
      location: { lat: 37.2, lng: 112.18 },
      types: ["locality", "political"],
    },
  ]);
  const guides = fakeGuides(E2E_GUIDES, [
    { title: "Osaka", km: 12.5 },
    { title: "Osaka (Texas)", km: null },
  ]);
  const paperless = fakePaperless([
    { id: 1, title: "Travel insurance", pages: 3, date: "2026-11-20" },
    { id: 2, title: "Way in", mime: "image/jpeg" },
  ]);
  const transit = fakeTransitLines(E2E_TRANSIT_LINES);
  const pictures = fakePictures("http://localhost");
  const integrations = { appReleases, places, paperless, guides, transit, pictures };
  const t = makeApp({ PAPERLESS_USER: "ana@example.com" }, {}, integrations);
  t.db.insert(schema.user).values({ id: "ana", name: "Ana", email: "ana@example.com" }).run();
  const seeded = seedDemoTrip(t.db, "ana");
  return { ...t, trip: seeded.tripId };
}

test("the answers still have all the Android app reads", async () => {
  const { app, call, trip } = demo();
  const get = async (path: string) => {
    const { status, body } = await call("ana", "GET", path);
    expect(status).toBe(200);
    return body;
  };
  // A Visit on a day that is somewhere else: a Conflict the demo doesn't have.
  const { destinations, days } = await get(`/trips/${trip}`);
  const { lat, lng } = destinations.at(-1);
  const { body: far } = await call("ana", "POST", `/trips/${trip}/ideas`, {
    name: "Far away",
    localName: "远",
    lat,
    lng,
  });
  const day = days.find((d: { isTravelDay: boolean }) => !d.isTravelDay).date;
  await call("ana", "POST", `/trips/${trip}/days/${day}/entries`, { kind: "visit", ideaId: far.id });
  const overview = await get(`/trips/${trip}`);
  const stay = overview.stops.flatMap((s: { stays: { id: string }[] }) => s.stays)[0].id;
  const link = async (paperlessId: number, ownerType: string, ownerId: string) =>
    (await call("ana", "POST", `/trips/${trip}/documents`, { ownerType, ownerId, paperlessId })).body;
  const document = await link(1, "trip", trip);
  await link(2, "stay", stay);
  // The app hands the file to a viewer by the Document's type.
  const file = await app.request(`/api/trips/${trip}/documents/${document.id}/file`, {
    headers: { "x-test-user": "ana" },
  });
  expect([file.status, file.headers.get("content-type")]).toEqual([200, "application/pdf"]);
  const all = (paths: string[]) => Promise.all(paths.map(get));
  const todos = await get(`/trips/${trip}/todos`);
  expect(todos.generated.filter((t: { conflict?: object }) => t.conflict)).toHaveLength(1);
  // What the travel guide lists; one of them is an Idea already, whose details the app keeps.
  const ref = "wikivoyage:Osaka/Minami#see/Lantern Museum";
  const near = (what: string) =>
    all(destinations.map((d: { id: string }) => `/trips/${trip}/destinations/${d.id}/${what}`));
  const suggestions = await near("suggestions");
  expect((await call("ana", "POST", `/trips/${trip}/ideas/from-place`, { ref })).status).toBe(201);
  await call("ana", "POST", `/trips/${trip}/ideas/${far.id}/hide`);
  const hidden = await get(`/trips/${trip}/ideas/hidden`);
  // The Trip borrows the picture of the Destination, a day that of its Visit.
  const ideasNow: { id: string; visits: { date: string; status: string }[] }[] = await get(
    `/trips/${trip}/ideas`,
  );
  const visited = ideasNow.find((i) => i.visits.some((v) => v.date !== day && v.status !== "skipped"))!;
  for (const what of [
    { of: "destination", id: overview.stops[0].destinationId },
    { of: "idea", id: visited.id },
    { of: "day", date: day },
  ]) {
    const body = { ...what, photoId: "seoul-palace" };
    expect((await call("ana", "PUT", `/trips/${trip}/picture`, body)).status).toBe(204);
  }
  const pictured = await get(`/trips/${trip}`);
  expect(pictured.trip.picture.from).toBeString();
  expect(
    new Set(pictured.days.map((d: { picture?: { from: string | null } }) => typeof d.picture?.from)),
  ).toEqual(new Set(["undefined", "object", "string"]));
  expect(hidden).toHaveLength(1);
  const answers = {
    config: [await get("/config")],
    suggestions,
    place: [await get(`/places/details?ref=${encodeURIComponent(ref)}`)],
    known: await near("places"),
    lines: await near("transit-lines"),
    trips: await get("/trips"),
    trip: [overview, pictured],
    pictures: await get("/pictures?q=osaka"),
    ideas: [...(await get(`/trips/${trip}/ideas`)), ...(await get(`/trips/${trip}/ideas?scope=everywhere`))],
    "all-ideas": await get("/ideas"),
    "hidden-ideas": hidden,
    inbox: await get(`/trips/${trip}/inbox`),
    todos: [todos],
    documents: [await get(`/trips/${trip}/documents`)],
    update: [await get("/android/latest")],
    places: [await get("/places/autocomplete?input=Lantern&session=s&near=34.6,135.5")],
    cities: await all(["/places/cities?q=Pingy&session=s", "/places/cities?q=Osa&session=s"]),
    city: [await get("/places/cities/google%3Apingyao?name=Pingyao&session=s&country=CN")],
    stop: await all(overview.stops.map((s: { id: string }) => `/trips/${trip}/stops/${s.id}`)),
    day: await all(overview.days.map((d: { date: string }) => `/trips/${trip}/days/${d.date}`)),
  };
  for (const [name, answer] of Object.entries(answers)) {
    expect({ [name]: breaks(await fixture(name), answer) }).toEqual({ [name]: [] });
  }
});

test("the server still takes every change the Android app sends", async () => {
  const { call, trip } = demo();
  const { body: overview } = await call("ana", "GET", `/trips/${trip}`);
  const { body: ideas } = await call("ana", "GET", `/trips/${trip}/ideas`);
  const { body: todos } = await call("ana", "GET", `/trips/${trip}/todos`);
  const free = overview.days.filter(
    (d: { visits: number; isTravelDay: boolean }) => !d.visits && !d.isTravelDay,
  );
  const values: Record<string, string> = {
    trip,
    date: free[0].date,
    other: free[1].date,
    entry: crypto.randomUUID(),
    again: crypto.randomUUID(),
    note: crypto.randomUUID(),
    item: crypto.randomUUID(),
    idea: ideas.find((i: { visits: unknown[] }) => !i.visits.length).id,
    todo: todos.manual.find((t: { done: boolean }) => !t.done).id,
    destination: overview.destinations[0].id,
    newTrip: crypto.randomUUID(),
    placeIdea: crypto.randomUUID(),
    linkIdea: crypto.randomUUID(),
    newIdea: crypto.randomUUID(),
    guideIdea: crypto.randomUUID(),
    sharedIdea: crypto.randomUUID(),
    sharedPlace: crypto.randomUUID(),
    inboxIdea: crypto.randomUUID(),
    newDestination: crypto.randomUUID(),
    stop: crypto.randomUUID(),
    otherStop: crypto.randomUUID(),
    newTodo: crypto.randomUUID(),
    otherTodo: crypto.randomUUID(),
    leg: crypto.randomUUID(),
    extra: crypto.randomUUID(),
  };
  const extra = { kind: "note", id: values.extra, note: "Bring an umbrella" };
  await call("ana", "POST", `/trips/${trip}/days/${values.other}/entries`, extra);
  const writes: { method: string; path: string; body: unknown }[] = await fixture("writes");
  const changed: unknown[] = [];
  const made: unknown[] = [];
  for (const write of writes) {
    if (write.path.includes("{oldLeg}")) {
      const { body } = await call("ana", "GET", `/trips/${values.newTrip}`);
      const legs: { id: string; fromStopId: string | null }[] = body.legs;
      values.oldLeg = legs.find((leg) => !leg.fromStopId)!.id;
    }
    const filled = JSON.stringify(write).replace(/\{(\w+)\}/g, (_, name: string) => values[name]!);
    const { method, path, body } = JSON.parse(filled) as (typeof writes)[number];
    const answer = await call("ana", method, `/${path}`, body ?? undefined);
    expect({ method, path: write.path, ok: answer.status < 300, body: answer.body }).toMatchObject({
      ok: true,
    });
    if (/(stops\/(.*resize|order|dates)|entries\/(remove|move|day-trip))$/.test(write.path)) {
      changed.push(answer.body);
      // A list of its own: the app sends back what it was answered with.
      values.undo = answer.body.undo.join('","');
    }
    if (method === "POST" && /\/ideas(\/from-place)?$/.test(write.path)) made.push(answer.body);
  }
  const { body: after } = await call("ana", "GET", `/trips/${trip}/todos`);
  expect(after.manual.find((t: { id: string }) => t.id === values.todo).done).toBe(true);
  expect(after.manual.find((t: { id: string }) => t.id === values.newTodo)).toMatchObject({
    title: "Buy the Rail Pass",
    notes: "At the station",
    linkId: values.destination,
    due: "2026-11-01",
  });
  expect(after.manual.some((t: { id: string }) => t.id === values.otherTodo)).toBe(false);
  const { body: day } = await call("ana", "GET", `/trips/${trip}/days/${values.date}`);
  expect(day.settings).toMatchObject({ startTime: "08:00", endTime: null, title: "Old town on foot" });
  expect(day.items.flatMap((i: { entry?: object }) => (i.entry ? [i.entry] : []))).toMatchObject([
    {
      id: values.again,
      anchorTime: null,
      durationMin: null,
      hopMode: "walk",
      dayTripFromId: values.destination,
      price: 250000,
      currency: "JPY",
    },
  ]);
  const { body: other } = await call("ana", "GET", `/trips/${trip}/days/${values.other}`);
  expect(other.items.flatMap((i: { entry?: object }) => (i.entry ? [i.entry] : []))).toMatchObject([
    { id: values.note, note: "Buy water and fruit", anchorTime: "08:30" },
  ]);
  expect(breaks(await fixture("changed"), changed)).toEqual([]);
  // An Idea that was just made is put on a day without fetching the list again.
  expect(breaks(await fixture("idea"), made)).toEqual([]);
  // The app opens the Trip by the id it made up.
  const { body: created } = await call("ana", "GET", `/trips/${values.newTrip}`);
  expect(created.trip).toMatchObject({
    name: "Taiwan!",
    startDate: "2027-03-02",
    endDate: "2027-03-16",
    notes: "## Money\nCash for markets",
  });
  // Its Stops moved as the app says before it sends the change (rules/Route.kt).
  expect(created.stops).toMatchObject([
    { id: values.stop, arriveDate: "2027-03-02", departDate: "2027-03-05", nights: 3 },
  ]);
  const { body: planned } = await call("ana", "GET", `/trips/${trip}/ideas`);
  const idea = (id: string) => planned.find((i: { id: string }) => i.id === id);
  expect(idea(values.placeIdea!)).toMatchObject({ name: "Lantern Alley Café", priority: "must" });
  expect(idea(values.linkIdea!)).toMatchObject({
    name: "Lanterns",
    category: "bar",
    lat: 34.6679,
    notes: "At night",
    ownDurationMin: 30,
  });
  expect(idea(values.inboxIdea!)).toMatchObject({ name: "Ramen", links: ["https://example.com/ramen"] });
  expect(idea(values.guideIdea!)).toMatchObject({ name: "Moon Bridge", localName: "月の橋" });
  expect(idea(values.newIdea!)).toBeUndefined();
  expect(idea(values.idea!).picture.id).toBe("seoul-palace");
  const { body: shown } = await call("ana", "GET", `/trips/${trip}`);
  expect(shown.trip.picture).toMatchObject({ id: "osaka-canal", from: null });
  expect(shown.destinations[0].picture.id).toBe("osaka-castle");
  expect(shown.days.find((d: { date: string }) => d.date === values.date).picture?.id).not.toBe(
    "kyoto-gates",
  );
});

test("the server tells the app which API it speaks", async () => {
  const { app } = makeApp();
  expect(await (await app.request("/api/health")).json()).toMatchObject({ api: API });
});
