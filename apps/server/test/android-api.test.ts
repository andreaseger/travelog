import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { API } from "../src/api-version.ts";
import { seedDemoTrip } from "../src/demo.ts";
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
  const t = makeApp({}, {}, { appReleases });
  t.db.insert(schema.user).values({ id: "ana", name: "Ana", email: "ana@example.com" }).run();
  const seeded = seedDemoTrip(t.db, "ana");
  return { ...t, trip: seeded.tripId };
}

test("the answers still have all the Android app reads", async () => {
  const { call, trip } = demo();
  const get = async (path: string) => {
    const { status, body } = await call("ana", "GET", path);
    expect(status).toBe(200);
    return body;
  };
  const overview = await get(`/trips/${trip}`);
  const all = (paths: string[]) => Promise.all(paths.map(get));
  const answers = {
    trips: await get("/trips"),
    trip: [overview],
    ideas: await get(`/trips/${trip}/ideas`),
    inbox: await get(`/trips/${trip}/inbox`),
    todos: [await get(`/trips/${trip}/todos`)],
    update: [await get("/android/latest")],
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
    item: crypto.randomUUID(),
    idea: ideas.find((i: { visits: unknown[] }) => !i.visits.length).id,
    todo: todos.manual.find((t: { done: boolean }) => !t.done).id,
    destination: overview.destinations[0].id,
    newTrip: crypto.randomUUID(),
  };
  const writes: { method: string; path: string; body: unknown }[] = await fixture("writes");
  for (const write of writes) {
    const filled = JSON.stringify(write).replace(/\{(\w+)\}/g, (_, name: string) => values[name]!);
    const { method, path, body } = JSON.parse(filled) as (typeof writes)[number];
    const answer = await call("ana", method, `/${path}`, body ?? undefined);
    expect({ method, path: write.path, ok: answer.status < 300, body: answer.body }).toMatchObject({
      ok: true,
    });
  }
  const { body: after } = await call("ana", "GET", `/trips/${trip}/todos`);
  expect(after.manual.find((t: { id: string }) => t.id === values.todo).done).toBe(true);
  // The app opens the Trip by the id it made up.
  const { body: created } = await call("ana", "GET", `/trips/${values.newTrip}`);
  expect(created.trip).toMatchObject({ name: "Taiwan", startDate: "2027-03-01", endDate: "2027-03-14" });
});

test("the server tells the app which API it speaks", async () => {
  const { app } = makeApp();
  expect(await (await app.request("/api/health")).json()).toMatchObject({ api: API });
});
