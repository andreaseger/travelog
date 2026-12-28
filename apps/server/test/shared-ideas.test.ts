import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { nearId } from "../src/services/idea-rows.ts";
import { makeApp } from "./helpers.ts";

// Ideas are shared by all Trips (ADR 0010): a Trip shows those near its Stops by itself, and says for
// itself only what it does with them.

const ME = "ana";
const PLACES = fakePlaces([
  {
    ref: "google:N1",
    name: "Old Castle",
    address: "Park 1",
    location: { lat: 34.687, lng: 135.526 },
    types: [],
  },
]);

function setup() {
  const t = makeApp({}, {}, { places: PLACES });
  const api = async (method: string, path: string, body?: unknown, user = ME) => {
    const res = await t.call(user, method, path, body);
    if (res.status >= 400) throw Object.assign(new Error(res.body.error), { status: res.status });
    return res.body;
  };
  /** A Trip with one Stop for each city given. */
  const trip = async (
    name: string,
    dates: [string, string],
    cities: [string, number, number][],
    user = ME,
  ) => {
    const made = await api("POST", "/trips", { name, startDate: dates[0], endDate: dates[1] }, user);
    for (const [city, lat, lng] of cities) {
      const d = await api(
        "POST",
        `/trips/${made.id}/destinations`,
        { name: city, timeZone: "Asia/Tokyo", lat, lng },
        user,
      );
      const stop = { destinationId: d.id, arriveDate: dates[0], departDate: dates[1] };
      await api("POST", `/trips/${made.id}/stops`, stop, user);
    }
    return made.id as string;
  };
  const names = async (tripId: string, query = "") =>
    (await api("GET", `/trips/${tripId}/ideas${query}`)).map((i: { name: string }) => i.name);
  const ideaOn = async (tripId: string, name: string) =>
    (await api("GET", `/trips/${tripId}/ideas`)).find((i: { name: string }) => i.name === name);
  const all = async (name: string) =>
    (await api("GET", "/ideas")).find((i: { name: string }) => i.name === name);
  return { ...t, api, trip, names, ideaOn, all };
}

const OSAKA: [string, number, number] = ["Osaka", 34.6937, 135.5023];
const KYOTO: [string, number, number] = ["Kyoto", 35.0116, 135.7681];
const SPRING: [string, string] = ["2090-04-01", "2090-04-05"];
const PAST: [string, string] = ["2020-04-01", "2020-04-05"];
const castle = { name: "Castle", lat: 34.687, lng: 135.526, notes: "Go early" };
const lisbon = { name: "Tram", lat: 38.71, lng: -9.13 };

test("an Idea saved without a Trip shows on every Trip with a Stop near it, and nowhere else", async () => {
  const { api, trip, names } = setup();
  await api("POST", "/ideas", castle);
  await api("POST", "/ideas", lisbon);
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const kyoto = await trip("Kyoto", SPRING, [KYOTO]);
  expect(await names(osaka)).toEqual(["Castle"]);
  expect(await names(kyoto)).toEqual(["Castle"]);
  // Before there is a Stop, only everything at once helps.
  const blank = await trip("Blank", SPRING, []);
  expect(await names(blank)).toEqual([]);
  expect(await names(blank, "?scope=everywhere")).toEqual(["Castle", "Tram"]);
});

test("one added on a Trip stays there however far it is, and is in All Ideas", async () => {
  const { api, trip, names, all } = setup();
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  await api("POST", `/trips/${osaka}/ideas`, lisbon);
  expect(await names(osaka)).toEqual(["Tram"]);
  expect((await all("Tram")).trips).toMatchObject([{ tripId: osaka, hidden: false, over: false }]);
  await api("DELETE", `/trips/${osaka}`);
  expect((await all("Tram")).trips).toEqual([]);
});

test("one that only shows is planned, documented and changed by the id it has before it gets a row", async () => {
  const { api, trip, ideaOn, db } = setup();
  await api("POST", "/ideas", castle);
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const { id } = await ideaOn(osaka, "Castle");
  expect(db.select().from(schema.tripIdea).all()).toEqual([]);
  // Twice, as a phone that was offline sends them.
  await api("POST", `/trips/${osaka}/days/2090-04-02/entries`, { kind: "visit", ideaId: id });
  await api("POST", `/trips/${osaka}/days/2090-04-03/entries`, { kind: "visit", ideaId: id });
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { priority: "must" });
  expect(await ideaOn(osaka, "Castle")).toMatchObject({
    id,
    priority: "must",
    visits: [{ dayNumber: 2 }, { dayNumber: 3 }],
  });
  // Another Trip's id for it means nothing here.
  const kyoto = await trip("Kyoto", SPRING, [KYOTO]);
  const res = api("PATCH", `/trips/${kyoto}/ideas/${id}`, { priority: "must" });
  expect(res).rejects.toMatchObject({ status: 404 });
});

test("hiding is for one Trip: its Visits go, other Trips keep it, and it can be shown again", async () => {
  const { api, trip, names, ideaOn, all } = setup();
  await api("POST", "/ideas", castle);
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const kyoto = await trip("Kyoto", SPRING, [KYOTO]);
  const { id } = await ideaOn(osaka, "Castle");
  await api("POST", `/trips/${osaka}/days/2090-04-02/entries`, { kind: "visit", ideaId: id });
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { hidden: true });
  expect(await names(osaka)).toEqual([]);
  expect(await names(osaka, "?scope=everywhere")).toEqual([]);
  expect((await api("GET", `/trips/${osaka}/days/2090-04-02`)).items).toEqual([]);
  expect(await names(kyoto)).toEqual(["Castle"]);
  expect((await all("Castle")).trips).toMatchObject([{ tripId: osaka, hidden: true, dates: [] }]);
  expect(await api("GET", `/trips/${osaka}/ideas/hidden`)).toMatchObject([{ id, name: "Castle" }]);
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { hidden: false });
  expect(await names(osaka)).toEqual(["Castle"]);
});

test("notes and duration are shared until a Trip has its own, and can go back", async () => {
  const { api, trip, ideaOn } = setup();
  await api("POST", "/ideas", castle);
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const kyoto = await trip("Kyoto", SPRING, [KYOTO]);
  const { id } = await ideaOn(osaka, "Castle");
  const at = `/trips/${osaka}/ideas/${id}`;
  await api("PATCH", at, { notes: "Go late" });
  expect(await ideaOn(kyoto, "Castle")).toMatchObject({ notes: "Go late", ownNotes: null });
  await api("PATCH", at, { ownNotes: "With Grandma", ownDurationMin: 30 });
  // An app that knows only `notes` changes what it shows.
  await api("PATCH", at, { notes: "With Grandpa", durationMin: 45 });
  expect(await ideaOn(osaka, "Castle")).toMatchObject({ notes: "With Grandpa", durationMin: 45 });
  expect(await ideaOn(kyoto, "Castle")).toMatchObject({ notes: "Go late", durationMin: 60 });
  await api("PATCH", at, { ownNotes: null, ownDurationMin: null });
  expect(await ideaOn(osaka, "Castle")).toMatchObject({ notes: "Go late", durationMin: 60 });
});

test("only a Trip that is over tells where you have been, and only for its members", async () => {
  const { api, trip, ideaOn, all } = setup();
  await api("POST", "/ideas", castle);
  const next = await trip("Next", SPRING, [OSAKA]);
  const other = await trip("Other plan", SPRING, [OSAKA]);
  const past = await trip("Last time", PAST, [OSAKA]);
  const visit = async (tripId: string, date: string) => {
    const { id } = await ideaOn(tripId, "Castle");
    return api("POST", `/trips/${tripId}/days/${date}/entries`, { kind: "visit", ideaId: id });
  };
  const { id: planned } = await visit(other, "2090-04-02");
  await api("PATCH", `/trips/${other}/entries/${planned}`, { status: "done" });
  expect((await ideaOn(next, "Castle")).visited).toBeNull();
  const entry = await visit(past, "2020-04-02");
  expect((await ideaOn(next, "Castle")).visited).toEqual({
    tripId: past,
    tripName: "Last time",
    date: "2020-04-02",
  });
  expect((await ideaOn(past, "Castle")).visited).toBeNull();
  expect((await api("GET", "/ideas", undefined, "ben"))[0]).toMatchObject({ visited: null, trips: [] });
  await api("PATCH", `/trips/${past}/entries/${entry.id}`, { status: "skipped" });
  expect((await all("Castle")).visited).toBeNull();
});

test("adding a place again takes the one that is there, and shows it where it was hidden", async () => {
  const { api, trip, ideaOn, names } = setup();
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const kyoto = await trip("Kyoto", SPRING, [KYOTO]);
  await api("POST", `/trips/${osaka}/ideas/from-place`, { ref: "google:N1", notes: "Go early" });
  await api("POST", `/trips/${kyoto}/ideas/from-place`, { ref: "google:N1", notes: "Skip the queue" });
  await api("POST", "/ideas/from-place", { ref: "google:N1", links: ["https://a.example"] });
  expect(await api("GET", "/ideas")).toHaveLength(1);
  expect(await ideaOn(osaka, "Old Castle")).toMatchObject({
    notes: "Go early",
    links: ["https://a.example"],
  });
  const there = await ideaOn(kyoto, "Old Castle");
  expect(there).toMatchObject({ notes: "Skip the queue" });
  await api("PATCH", `/trips/${kyoto}/ideas/${there.id}`, { hidden: true });
  await api("POST", `/trips/${kyoto}/ideas/from-place`, { ref: "google:N1" });
  expect(await names(kyoto)).toEqual(["Old Castle"]);
});

test("deleting on a Trip: gone when it was only there, hidden when not; taking an add back does neither", async () => {
  const { api, trip, ideaOn, names, all } = setup();
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  await api("POST", `/trips/${osaka}/ideas`, { ...castle, id: "mine" });
  await api("DELETE", `/trips/${osaka}/ideas/mine`);
  expect(await all("Castle")).toBeUndefined();

  await api("POST", "/ideas", castle);
  const { id } = await ideaOn(osaka, "Castle");
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { priority: "must" });
  await api("DELETE", `/trips/${osaka}/ideas/${id}?takeBack=1`);
  expect(await ideaOn(osaka, "Castle")).toMatchObject({ id, priority: "want" });
  await api("DELETE", `/trips/${osaka}/ideas/${id}`);
  expect(await names(osaka)).toEqual([]);
  expect(await all("Castle")).toBeDefined();
});

test("in All Ideas a change reaches every Trip, and deleting takes the Visits along", async () => {
  const { api, trip, ideaOn, names, all, call } = setup();
  await api("POST", "/ideas", { ...castle, id: "c" });
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const { id } = await ideaOn(osaka, "Castle");
  await api("POST", `/trips/${osaka}/days/2090-04-02/entries`, { kind: "visit", ideaId: id });
  await api("PATCH", "/ideas/c", { name: "Big Castle" });
  expect(await names(osaka)).toEqual(["Big Castle"]);
  // Somebody else's Trip has it now too: it isn't mine to delete any more.
  const bens = await trip("Ben's", SPRING, [OSAKA], "ben");
  await call("ben", "PATCH", `/trips/${bens}/ideas/${nearId("c", bens)}`, { priority: "must" });
  expect((await call(ME, "DELETE", "/ideas/c")).status).toBe(409);
  await call("ben", "DELETE", `/trips/${bens}`);
  await api("DELETE", "/ideas/c");
  expect(await all("Big Castle")).toBeUndefined();
  expect((await api("GET", `/trips/${osaka}/days/2090-04-02`)).items).toEqual([]);
});

test("Same place? Yes makes them one and loses no note; no isn't asked again", async () => {
  const { api, trip, ideaOn, all, call } = setup();
  await api("POST", "/ideas", { ...castle, id: "one", name: "Osaka-jo Castle" });
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  await api("POST", `/trips/${osaka}/ideas`, {
    ...castle,
    id: "two",
    name: "Ōsaka-jō",
    notes: "Book the tower",
    durationMin: 120,
  });
  await api("POST", `/trips/${osaka}/days/2090-04-02/entries`, { kind: "visit", ideaId: "two" });
  expect((await all("Osaka-jo Castle")).maybeSame).toEqual(["two"]);
  await api("POST", "/ideas/one/keep-apart", { other: "two" });
  expect((await all("Osaka-jo Castle")).maybeSame).toEqual([]);
  expect((await all("Ōsaka-jō")).maybeSame).toEqual([]);

  await api("POST", "/ideas/one/merge", { other: "two" });
  expect(await all("Ōsaka-jō")).toBeUndefined();
  expect(await ideaOn(osaka, "Osaka-jo Castle")).toMatchObject({
    id: "two",
    notes: "Book the tower",
    durationMin: 120,
    visits: [{ dayNumber: 2 }],
  });
  // Two that one Trip has both of can't become one.
  await api("POST", `/trips/${osaka}/ideas`, { ...castle, id: "three", name: "Gate" });
  expect((await call(ME, "POST", "/ideas/one/merge", { other: "three" })).status).toBe(409);
});

test("undoing what was done with an Idea that only showed puts everything back", async () => {
  const { api, trip, ideaOn, db } = setup();
  await api("POST", "/ideas", { ...castle, id: "c" });
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const { id } = await ideaOn(osaka, "Castle");
  const changesNow = () => db.select().from(schema.change).where(eq(schema.change.tripId, osaka)).all();
  const known = new Set(changesNow().map((c) => c.id));
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { notes: "Go late", ownDurationMin: 15 });
  const changes = changesNow()
    .map((c) => c.id)
    .filter((c) => !known.has(c));
  await api("POST", `/trips/${osaka}/undo`, { changes });
  expect(await ideaOn(osaka, "Castle")).toMatchObject({ id, notes: "Go early", durationMin: 60 });
  expect(db.select().from(schema.tripIdea).all()).toEqual([]);
});

test("undoing a hide brings the Idea and its Visits back", async () => {
  const { api, trip, names, ideaOn } = setup();
  await api("POST", "/ideas", castle);
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const { id } = await ideaOn(osaka, "Castle");
  // One the Trip had no row for yet.
  const first = await api("POST", `/trips/${osaka}/ideas/${id}/hide`);
  expect(await names(osaka)).toEqual([]);
  await api("POST", `/trips/${osaka}/undo`, { changes: first.undo });
  expect(await names(osaka)).toEqual(["Castle"]);

  await api("POST", `/trips/${osaka}/days/2090-04-02/entries`, { kind: "visit", ideaId: id });
  const second = await api("POST", `/trips/${osaka}/ideas/${id}/hide`);
  expect((await api("GET", `/trips/${osaka}/days/2090-04-02`)).items).toEqual([]);
  await api("POST", `/trips/${osaka}/undo`, { changes: second.undo });
  expect(await ideaOn(osaka, "Castle")).toMatchObject({ id, visits: [{ dayNumber: 2 }] });
});

test("taking back an add that only brought a hidden Idea back hides it again and loses nothing", async () => {
  const { api, trip, names, all } = setup();
  const osaka = await trip("Osaka", SPRING, [OSAKA]);
  const add = (notes: string) => api("POST", `/trips/${osaka}/ideas/from-place`, { ref: "google:N1", notes });
  const { id } = await add("Go early");
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { hidden: true, priority: "must" });
  expect((await add("Again")).id).toBe(id);
  await api("POST", `/trips/${osaka}/days/2090-04-02/entries`, { kind: "visit", ideaId: id });
  await api("DELETE", `/trips/${osaka}/ideas/${id}?takeBack=1`);
  expect(await names(osaka)).toEqual([]);
  expect((await api("GET", `/trips/${osaka}/days/2090-04-02`)).items).toEqual([]);
  expect(await all("Old Castle")).toMatchObject({ notes: "Go early", trips: [{ hidden: true }] });
  await api("PATCH", `/trips/${osaka}/ideas/${id}`, { hidden: false });
  expect((await api("GET", `/trips/${osaka}/ideas`))[0]).toMatchObject({
    notes: "Go early",
    priority: "must",
  });
});

test("merging keeps the notes of an Idea that no Trip has", async () => {
  const { api, all } = setup();
  await api("POST", "/ideas", { ...castle, id: "one" });
  await api("POST", "/ideas", { ...castle, id: "two", name: "Osaka-jo", notes: "Book the tower" });
  await api("POST", "/ideas/one/merge", { other: "two" });
  expect((await all("Castle")).notes).toBe("Go early\n\nBook the tower");
});

test("saving to All Ideas again with the same id makes no second one", async () => {
  const { api } = setup();
  for (const _ of [1, 2])
    expect(await api("POST", "/ideas", { id: "t", name: "Train" })).toMatchObject({ id: "t" });
  expect(await api("GET", "/ideas")).toHaveLength(1);
});
