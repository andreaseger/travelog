import { schema } from "@travelog/domain/db";
import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { loadConfig } from "../src/config.ts";
import { type FakeDocument, fakePaperless } from "../src/integrations/fakes.ts";
import { IntegrationError } from "../src/integrations/types.ts";
import { makeApp } from "./helpers.ts";

// Documents live in Paperless (a fake here). Ana's Paperless it is; Ben is a Co-editor, Cho isn't
// in the Trip.

const ANA = "ana";
const BEN = "ben";
const CHO = "cho";
const ENV = { PAPERLESS_USER: "ana@example.com", PAPERLESS_PUBLIC_URL: "https://paperless.example.com" };
const SOON = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const LATER = new Date(Date.now() + 34 * 86_400_000).toISOString().slice(0, 10);

async function setup(docs: FakeDocument[] = [], env: Record<string, string> = ENV) {
  const paperless = fakePaperless(docs);
  const t = makeApp(env, {}, { paperless });
  for (const id of [ANA, BEN, CHO])
    t.db
      .insert(schema.user)
      .values({ id, name: id, email: `${id}@example.com`, emailVerified: true })
      .run();
  const { call } = t;
  const newTrip = async (name: string, startDate = SOON, endDate = LATER) => {
    const trip = (await call(ANA, "POST", "/trips", { name, startDate, endDate })).body;
    const base = `/trips/${trip.id}`;
    const city = (await call(ANA, "POST", `${base}/destinations`, { name: "Osaka", lat: 34.69, lng: 135.5 }))
      .body;
    const stop = (
      await call(ANA, "POST", `${base}/stops`, {
        destinationId: city.id,
        arriveDate: startDate,
        departDate: endDate,
      })
    ).body;
    return { trip, base, stop, docs: `${base}/documents` };
  };
  const main = await newTrip("Japan");
  t.db.insert(schema.tripMember).values({ tripId: main.trip.id, userId: BEN, role: "coeditor" }).run();
  const stay = (
    await call(ANA, "POST", `${main.base}/stops/${main.stop.id}/stays`, {
      name: "Lantern Hotel",
      checkInDate: SOON,
      checkOutDate: LATER,
      bookingRef: "DEMO-3307",
    })
  ).body;
  const atStay = { ownerType: "stay", ownerId: stay.id };
  const link = async (paperlessId: number, owner: object = atStay) =>
    (await call(ANA, "POST", main.docs, { ...owner, paperlessId })).body;
  const list = async (user = ANA) => (await call(user, "GET", main.docs)).body;
  const file = (user: string, id: string, path = main.docs) =>
    t.app.request(`/api${path}/${id}/file`, { headers: { "x-test-user": user } });
  const upload = (
    user: string,
    owner: Record<string, string> = atStay,
    name = "ticket.pdf",
    bytes = "%PDF-1",
  ) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ ...owner, title: "Ticket" })) form.set(key, value);
    form.set("file", new File([bytes], name, { type: "application/pdf" }));
    return t.app.request(`/api${main.docs}/uploads`, {
      method: "POST",
      headers: { "x-test-user": user },
      body: form,
    });
  };
  return { ...t, ...main, paperless, stay, atStay, link, list, file, upload, newTrip };
}

const CONFIRMATION: FakeDocument = {
  id: 7,
  title: "Booking confirmation",
  text: "Reference DEMO-3307 PRIVATE-TEXT",
  pages: 2,
  date: "2026-12-03",
};

test("without Paperless there are no Documents, and its settings are checked", async () => {
  const { call } = makeApp();
  expect((await call(ANA, "GET", "/documents/access")).body).toMatchObject({ enabled: false });
  const { body: trip } = await call(ANA, "POST", "/trips", { name: "T", startDate: SOON, endDate: LATER });
  expect((await call(ANA, "GET", `/trips/${trip.id}/documents`)).status).toBe(404);
  expect(() => loadConfig({ PAPERLESS_URL: "http://paperless:8000" })).toThrow("PAPERLESS_TOKEN");
  expect(() => loadConfig({ PAPERLESS_URL: "javascript:alert(1)", PAPERLESS_TOKEN: "x" })).toThrow();
});

test("the user of the Paperless links a document; every member sees and opens it, nobody else", async () => {
  const s = await setup([CONFIRMATION]);
  const doc = await s.link(7);
  expect(doc).toMatchObject({ title: "Booking confirmation", mime: "application/pdf", pages: 2 });
  // Again changes nothing.
  expect((await s.link(7)).id).toBe(doc.id);

  const [ana, ben] = [await s.list(ANA), await s.list(BEN)];
  expect(ana.documents[0].openUrl).toBe("https://paperless.example.com/documents/7/details");
  expect(ben.documents).toEqual([{ ...ana.documents[0], openUrl: null }]);
  expect((await s.call(CHO, "GET", s.docs)).status).toBe(404);

  expect(await (await s.file(BEN, doc.id)).text()).toStartWith("%PDF");
  expect((await s.file(CHO, doc.id)).status).toBe(404);
  // Only by the id of the link, in its own Trip.
  expect((await s.file(ANA, "7")).status).toBe(404);
  const other = await s.newTrip("Other");
  expect((await s.file(ANA, doc.id, other.docs)).status).toBe(404);
});

test("only the user of the Paperless gets to know what else is in it", async () => {
  const s = await setup([CONFIRMATION, { ...CONFIRMATION, id: 8, hidden: true }]);
  const owner = new URLSearchParams(s.atStay);
  const asks: [string, string, unknown?][] = [
    ["GET", `${s.docs}/search?${owner}&q=booking`],
    ["GET", `${s.docs}/suggestions?${owner}`],
    ["GET", `${s.docs}/inbox`],
    ["GET", `${s.docs}/owners`],
    ["PUT", `${s.docs}/dismissed/7`],
    ["DELETE", `${s.docs}/dismissed/7`],
    ["POST", s.docs, { ...s.atStay, paperlessId: 7 }],
    ["GET", "/documents/status"],
  ];
  s.paperless.calls.length = 0;
  for (const [method, path, body] of asks) {
    expect((await s.call(BEN, method, path, body)).status, `${method} ${path}`).toBe(403);
  }
  expect(s.paperless.calls).toEqual([]);

  const found = await s.call(ANA, "GET", `${s.docs}/search?${owner}&q=booking`);
  expect(found.body).toEqual([expect.objectContaining({ paperlessId: 7, linked: false })]);
  // The text is for matching on the server only.
  expect(JSON.stringify(found.body)).not.toContain("PRIVATE-TEXT");
  // One that Paperless doesn't show its Travelog user, or an owner of another Trip, is refused.
  expect((await s.call(ANA, "POST", s.docs, { ...s.atStay, paperlessId: 8 })).status).toBe(404);
  const other = await s.newTrip("Other");
  expect((await s.call(ANA, "POST", other.docs, { ...s.atStay, paperlessId: 7 })).status).toBe(404);
  // Without PAPERLESS_USER nobody is that person.
  const nobody = await setup([CONFIRMATION], {});
  expect((await nobody.call(ANA, "GET", `${nobody.docs}/inbox`)).status).toBe(403);
});

test("files are safe to serve: allowed types as they are, anything else as a download", async () => {
  const s = await setup([
    CONFIRMATION,
    { id: 8, title: 'Way "in"\n photo', mime: "image/jpeg" },
    { id: 9, title: "Page", mime: "text/html", file: new TextEncoder().encode("<script>1</script>") },
    { id: 10, title: "Drawing", mime: "image/svg+xml" },
  ]);
  const headers = async (id: number) => (await s.file(ANA, (await s.link(id)).id)).headers;
  for (const id of [7, 8, 9, 10]) {
    const h = await headers(id);
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("content-security-policy")).toContain("default-src 'none'; sandbox");
    expect(h.get("cache-control")).toBe("private, no-store");
  }
  expect((await headers(7)).get("content-type")).toBe("application/pdf");
  expect((await headers(8)).get("content-disposition")).toBe(
    "inline; filename*=UTF-8''Way%20%22in%22%0A%20photo",
  );
  for (const id of [9, 10]) {
    expect((await headers(id)).get("content-type")).toBe("application/octet-stream");
    expect((await headers(id)).get("content-disposition")).toStartWith("attachment");
  }
});

test("a removed link comes back with Undo, for whoever removed it", async () => {
  const s = await setup([CONFIRMATION]);
  const doc = await s.link(7);
  expect((await s.call(BEN, "DELETE", `${s.docs}/${doc.id}`)).status).toBe(204);
  expect((await s.list()).documents).toEqual([]);
  expect((await s.file(ANA, doc.id)).status).toBe(404);
  // A member who comes later finds the id in no history they could use.
  s.db.insert(schema.tripMember).values({ tripId: s.trip.id, userId: CHO, role: "coeditor" }).run();
  expect((await s.call(CHO, "POST", `${s.docs}/${doc.id}/restore`)).status).toBe(404);
  expect((await s.call(BEN, "POST", `${s.docs}/${doc.id}/restore`)).status).toBe(204);
  expect((await s.list()).documents.map((d: { id: string }) => d.id)).toEqual([doc.id]);

  const history = JSON.stringify(s.db.select().from(schema.change).all());
  expect(history).toContain('"document"');
  expect(history).not.toContain("Booking confirmation");
});

test("a deleted Stay takes its Documents along, and Undo brings them back with it", async () => {
  const s = await setup([CONFIRMATION]);
  const doc = await s.link(7);
  await s.call(ANA, "DELETE", `${s.base}/stays/${s.stay.id}`);
  expect((await s.list()).documents).toEqual([]);
  expect((await s.file(ANA, doc.id)).status).toBe(404);
  const { id, name, checkInDate, checkOutDate } = s.stay;
  await s.call(ANA, "POST", `${s.base}/stops/${s.stop.id}/stays`, { id, name, checkInDate, checkOutDate });
  expect((await s.list()).documents).toHaveLength(1);
});

test("an upload gets both tags, is being read until Paperless is done, then links itself", async () => {
  const s = await setup();
  expect((await s.upload(CHO)).status).toBe(404);
  expect((await s.upload(BEN)).status).toBe(201);
  const tag = s.paperless.tagList.find((t) => t.name === "Japan")!;
  expect(tag.parent).toBe(1);
  expect(s.paperless.uploads).toEqual([{ title: "Ticket", tagIds: [1, tag.id], mime: "application/pdf" }]);

  // Stored, so a reload or another phone sees it too.
  expect((await s.list(ANA)).uploads).toMatchObject([{ title: "Ticket", problem: null }]);
  expect((await s.call(BEN, "GET", `${s.docs}/uploads`)).body).toHaveLength(1);
  expect((await s.call(BEN, "GET", `${s.docs}/uploads`)).body).toEqual([]);
  expect(await s.list()).toMatchObject({ documents: [{ title: "Ticket", ownerId: s.stay.id }], uploads: [] });

  // The tag follows the Trip's name; it isn't made twice.
  await s.call(ANA, "PATCH", s.base, { name: "Japan in spring" });
  await s.call(ANA, "GET", `${s.docs}/inbox`);
  await s.upload(ANA);
  expect(s.paperless.tagList.map((t) => t.name)).toEqual(["Travel", "Japan in spring"]);
});

test("tags: a name that is taken gets the year, and without the right only the main one is used", async () => {
  const s = await setup();
  s.paperless.tagList.push({ id: 50, name: "Japan", parent: null });
  await s.upload(ANA);
  expect(s.paperless.tagList.at(-1)!.name).toBe(`Japan (${SOON.slice(0, 4)})`);

  const refused = await setup();
  refused.paperless.mayTag = false;
  expect((await refused.upload(ANA)).status).toBe(201);
  expect(refused.paperless.uploads[0]!.tagIds).toEqual([1]);
  expect((await refused.call(ANA, "GET", "/documents/status")).body).toMatchObject({
    version: "3.6.3",
    problem: null,
    tripTags: false,
  });
});

test("an upload that fails says why; a duplicate is linked only if it may be", async () => {
  const s = await setup([CONFIRMATION, { id: 8, title: "SECRET diary", tagIds: [] }]);
  const outcome = async (user: string, result: typeof s.paperless.outcome) => {
    s.paperless.outcome = result;
    await s.upload(user);
    const [left] = (await s.call(user, "GET", `${s.docs}/uploads`)).body;
    if (left) await s.call(user, "DELETE", `${s.docs}/uploads/${left.id}`);
    return left?.problem ?? null;
  };
  expect(await outcome(ANA, { state: "failed" })).toBe("Paperless couldn't read this file.");
  // Ben learns nothing about a document without the travel tag, not even its title.
  const mine = { state: "duplicate", documentId: 8, inTrash: false } as const;
  expect(await outcome(BEN, mine)).toContain("may not link it");
  expect((await s.list()).documents).toEqual([]);
  expect(await outcome(BEN, { state: "duplicate", documentId: 7, inTrash: false })).toBeNull();
  expect(await outcome(ANA, mine)).toBeNull();
  expect((await s.list()).documents).toHaveLength(2);
  expect(await outcome(ANA, { state: "duplicate", documentId: 99, inTrash: true })).toContain("trash");
  // Without the right to see tasks it doesn't wait for ever.
  s.paperless.task = async () => {
    throw new IntegrationError("A right is missing", 502, 403);
  };
  expect(await outcome(ANA, null)).toContain("A right is missing");
});

test("too large a file is refused before Paperless sees it", async () => {
  const s = await setup([], { ...ENV, PAPERLESS_MAX_MB: "1" });
  const res = await s.upload(ANA, s.atStay, "big.pdf", "x".repeat(1_100_000));
  expect(res.status).toBe(413);
  expect(s.paperless.uploads).toEqual([]);
});

test("the Inbox: what is new with the travel tag, in one Trip, until linked or dismissed", async () => {
  // An old archive stays out: watching starts with the first connection.
  const s = await setup([{ ...CONFIRMATION, id: 1 }]);
  const second = await s.newTrip("Second", LATER, LATER);
  const inbox = async (docs = s.docs) => (await s.call(ANA, "GET", `${docs}/inbox`)).body;
  // The newest comes first.
  const newest = new Date(Date.now() + 5000).toISOString();
  s.paperless.add({ id: 7, title: "Confirmation", text: "DEMO-3307", added: newest });
  s.paperless.add({ id: 8, title: "Insurance" });
  s.paperless.add({ id: 9, title: "Salary slip", tagIds: [] });
  const first = await inbox();
  expect(first.items).toEqual([
    expect.objectContaining({
      paperlessId: 7,
      match: {
        ...s.atStay,
        name: "Lantern Hotel",
        where: "Osaka",
        reason: { kind: "bookingRef", value: "DEMO-3307" },
      },
    }),
    expect.objectContaining({ paperlessId: 8, match: null }),
  ]);
  expect((await inbox(second.docs)).items).toEqual([]);

  await s.link(7);
  await s.call(ANA, "PUT", `${s.docs}/dismissed/8`);
  expect((await inbox()).items).toEqual([]);
  // Nothing says it is for the second Trip, so it isn't offered there next.
  expect((await inbox(second.docs)).items).toEqual([]);
  await s.call(ANA, "DELETE", `${s.docs}/dismissed/8`);
  expect((await inbox()).items).toHaveLength(1);
});

test("the Inbox: a Trip's tag decides before a match", async () => {
  const s = await setup();
  const second = await s.newTrip("Second");
  await s.call(ANA, "GET", `${s.docs}/inbox`);
  s.paperless.tagList.push({ id: 60, name: "Second", parent: 1 });
  s.db
    .insert(schema.paperlessTripTag)
    .values({ tripId: second.trip.id, tagId: 60, tripName: "Second", made: false })
    .run();
  s.paperless.add({ id: 7, title: "Confirmation", text: "DEMO-3307", tagIds: [1, 60] });
  // One answer of Paperless is good for a moment, so ask a server that hasn't yet.
  const fresh = makeAppOn(s);
  expect((await fresh(`${s.docs}/inbox`)).items).toEqual([]);
  expect((await fresh(`${second.docs}/inbox`)).items).toMatchObject([{ paperlessId: 7, match: null }]);
});

test("suggestions are what matches; the reason is told", async () => {
  const s = await setup([CONFIRMATION, { id: 8, title: "Insurance" }]);
  const { body } = await s.call(ANA, "GET", `${s.docs}/suggestions?${new URLSearchParams(s.atStay)}`);
  expect(body).toMatchObject([{ paperlessId: 7, reason: { kind: "bookingRef", value: "DEMO-3307" } }]);
});

test("while Paperless is away the rows are still there, and opening says so", async () => {
  const s = await setup([CONFIRMATION]);
  const doc = await s.link(7);
  s.paperless.down = true;
  expect((await s.list()).documents).toHaveLength(1);
  const res = await s.file(ANA, doc.id);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ error: "Paperless can't be reached" });
  expect((await s.call(ANA, "GET", `${s.docs}/inbox`)).body).toEqual({
    items: [],
    problem: "Paperless can't be reached",
  });
  // It is left alone for a while instead of asked every time.
  s.paperless.calls.length = 0;
  await s.call(ANA, "GET", `${s.docs}/inbox`);
  expect(s.paperless.calls).toEqual([]);
  expect((await s.call(ANA, "GET", "/documents/status")).body.problem).toBe("Paperless can't be reached");
});

test("Share links, the calendar feed and exports say nothing about Documents", async () => {
  const s = await setup([CONFIRMATION]);
  const doc = await s.link(7);
  await s.link(7, { ownerType: "trip", ownerId: s.trip.id });
  const { shareToken } = (await s.call(ANA, "POST", `${s.base}/sharing/link`)).body;
  const { icsToken } = s.db.select().from(schema.trip).where(eq(schema.trip.id, s.trip.id)).get()!;
  const pages = await Promise.all(
    [
      `/api/share/${shareToken}`,
      `/api/share/${shareToken}/days/${SOON}`,
      `/ics/${icsToken}.ics`,
      `/api${s.base}/export.kml`,
    ].map(async (path) => s.app.request(path, { headers: { "x-test-user": BEN } })),
  );
  for (const page of pages) {
    expect(page.status).toBe(200);
    expect(await page.text()).not.toMatch(/Booking confirmation|document"/i);
  }
  for (const path of ["", `/${doc.id}/file`])
    expect((await s.app.request(`/api/share/${shareToken}/documents${path}`)).status).toBe(404);
});

/** A second server on the same database and Paperless, asked as Ana. */
function makeAppOn(s: Awaited<ReturnType<typeof setup>>) {
  const { app } = makeApp(ENV, {}, { paperless: s.paperless }, s.db);
  return async (path: string) =>
    (await app.request(`/api${path}`, { headers: { "x-test-user": ANA } })).json();
}
