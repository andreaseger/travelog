import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { makeApp } from "./helpers.ts";
import { signIn } from "./oauth.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const today = () => new Date().toISOString().slice(0, 10);

test("a default for all Trips reaches a Trip and its Stops until they set their own", async () => {
  const { call, base, osakaD } = await routeFixture();
  const osaka = async () => {
    const { body } = await call(OWNER, "GET", base);
    return { trip: body.trip.reachKm, ...body.destinations.find((d: any) => d.id === osakaD.id) };
  };
  expect(await osaka()).toMatchObject({ trip: 130, reachKm: 130, currency: "EUR", own: { reachKm: null } });

  await call(OWNER, "PATCH", "/defaults", { reachKm: 100, currency: "CHF" });
  expect(await osaka()).toMatchObject({ trip: 100, reachKm: 100, currency: "CHF" });
  await call(OWNER, "PATCH", base, { reachKm: 200 });
  expect(await osaka()).toMatchObject({ trip: 200, reachKm: 200, currency: "CHF" });
  const own = await call(OWNER, "PATCH", `${base}/destinations/${osakaD.id}`, {
    reachKm: 50,
    currency: "JPY",
  });
  expect(own.body).toMatchObject({ reachKm: 50, currency: "JPY", own: { reachKm: 50, currency: "JPY" } });
  expect(await osaka()).toMatchObject({ trip: 200, reachKm: 50, currency: "JPY" });

  // Back to what the level above says, one level at a time.
  await call(OWNER, "PATCH", `${base}/destinations/${osakaD.id}`, { reachKm: null, currency: null });
  expect(await osaka()).toMatchObject({ reachKm: 200, currency: "CHF", own: { reachKm: null } });
  await call(OWNER, "PATCH", base, { reachKm: null });
  expect(await osaka()).toMatchObject({ reachKm: 100 });

  expect((await call(OWNER, "GET", "/defaults")).body).toMatchObject({
    canEdit: true,
    own: { reachKm: 100, currency: "CHF", dayStart: null },
    trips: [{ name: "Korea → Japan", own: { reachKm: null } }],
  });
});

test("a day starts when all Trips say, the Trip, or the day itself", async () => {
  const { call, base } = await routeFixture();
  const start = async (date: string) => (await call(OWNER, "GET", `${base}/days/${date}`)).body.start;
  await call(OWNER, "PATCH", "/defaults", { dayStart: "08:00" });
  expect(await start("2027-04-02")).toBe("08:00");
  await call(OWNER, "PATCH", base, { dayStart: "10:00" });
  await call(OWNER, "PATCH", `${base}/days/2027-04-03`, { startTime: "06:30" });
  expect([await start("2027-04-02"), await start("2027-04-03")]).toEqual(["10:00", "06:30"]);
});

test("moving the default Home takes Trips to come along, never one that has started or has its own", async () => {
  const { call } = makeApp();
  const trip = async (name: string, startDate: string, extra = {}) =>
    (await call(OWNER, "POST", "/trips", { name, startDate, endDate: "2099-12-31", ...extra })).body.id;
  const past = await trip("Past", today());
  const next = await trip("Next", "2099-01-01");
  const own = await trip("Own", "2099-01-01", { homeName: "Linz" });
  // The same as the default, but set: it stays when the default moves.
  const same = await trip("Same", "2099-01-01", { homeName: "Vienna", homeTimeZone: "Europe/Vienna" });
  await call(OWNER, "PATCH", "/defaults", { homeName: "Berlin", homeTimeZone: "Europe/Berlin" });
  const home = async (id: string) => {
    const { trip } = (await call(OWNER, "GET", `/trips/${id}`)).body;
    return [trip.homeName, trip.homeTimeZone];
  };
  expect(await home(past)).toEqual(["Vienna", "Europe/Vienna"]);
  expect(await home(next)).toEqual(["Berlin", "Europe/Berlin"]);
  expect(await home(own)).toEqual(["Linz", "Europe/Vienna"]);
  expect(await home(same)).toEqual(["Vienna", "Europe/Vienna"]);
  // Name and time zone go together, also on the way back.
  await call(OWNER, "PATCH", `/trips/${own}`, { homeName: null });
  expect(await home(own)).toEqual(["Berlin", "Europe/Berlin"]);
});

test("only people of the server change the defaults, not a Co-editor invited to one Trip", async () => {
  const t = makeApp({ ALLOWED_EMAILS: "ana@example.com", E2E: "1" }, { agent: { kind: "agent" } });
  const ana = await signIn(t, "ana@example.com");
  const trip = { name: "Japan", startDate: "2027-04-01", endDate: "2027-04-03" };
  const { id } = (await t.call(ana.userId, "POST", "/trips", trip)).body;
  await t.call(ana.userId, "POST", `/trips/${id}/sharing/members`, { email: "ben@example.com" });
  const ben = await signIn(t, "ben@example.com");
  expect((await t.call(ben.userId, "PATCH", "/defaults", { reachKm: 50 })).status).toBe(403);
  expect((await t.call("agent", "PATCH", "/defaults", { reachKm: 50 })).status).toBe(403);
  // The Trip itself is his to edit, and he sees what the defaults are.
  expect((await t.call(ben.userId, "PATCH", `/trips/${id}`, { reachKm: 60 })).status).toBe(200);
  expect((await t.call(ben.userId, "GET", "/defaults")).body).toMatchObject({ canEdit: false, own: {} });
  expect((await t.call(ana.userId, "PATCH", "/defaults", { reachKm: 50 })).status).toBe(200);
  expect((await t.app.request("/api/defaults")).status).toBe(401);
});

test("a price without a currency gets the one of its place, and keeps it when settings change", async () => {
  const f = await routeFixture();
  const { call, base } = f;
  await call(OWNER, "PATCH", base, { currency: "USD" });
  await call(OWNER, "PATCH", `${base}/destinations/${f.osakaD.id}`, { currency: "JPY" });
  await call(OWNER, "PATCH", `${base}/destinations/${f.busanD.id}`, { currency: "KRW" });

  const stay = (id: string, patch: object) => call(OWNER, "PATCH", `${base}/stays/${id}`, patch);
  expect((await stay(f.osakaHotel.id, { price: 9000 })).body.currency).toBe("JPY");
  expect((await stay(f.seoulHotel.id, { price: 9000 })).body.currency).toBe("USD");
  // A Leg takes the Stop it leaves; from Home, the Trip.
  const option = async (legId: string) =>
    (await call(OWNER, "POST", `${base}/legs/${legId}/options`, { mode: "ferry", price: 500 })).body.currency;
  expect([await option(f.ferryLeg.id), await option(f.homeLeg.id)]).toEqual(["KRW", "USD"]);
  // A Visit takes the place it is at, even on a day whose Stop is another.
  const visit = async (date: string, idea: object) => {
    const { id } = (await call(OWNER, "POST", `${base}/ideas`, { name: "Somewhere", ...idea })).body;
    const entry = { kind: "visit", ideaId: id, price: 700 };
    return (await call(OWNER, "POST", `${base}/days/${date}/entries`, entry)).body;
  };
  const castle = await visit("2027-04-06", { lat: 34.687, lng: 135.526 });
  expect(castle.currency).toBe("JPY");
  expect((await visit("2027-04-06", {})).currency).toBe("KRW");

  await call(OWNER, "PATCH", `${base}/destinations/${f.osakaD.id}`, { currency: "EUR" });
  const changed = await call(OWNER, "PATCH", `${base}/entries/${castle.id}`, { price: 800 });
  expect(changed.body).toMatchObject({ price: 800, currency: "JPY" });
  expect((await stay(f.osakaHotel.id, { price: 8000 })).body.currency).toBe("JPY");
});

test("the Share link and the KML export show only the local names the Trip shows", async () => {
  const f = await routeFixture();
  const { call, base } = f;
  await call(OWNER, "PATCH", `${base}/destinations/${f.osakaD.id}`, { localName: "大阪", lang: "ja" });
  await call(OWNER, "PATCH", `${base}/destinations/${f.seoulD.id}`, { localName: "서울", lang: "ko" });
  const idea = { name: "Castle", localName: "大阪城", lat: 34.687, lng: 135.526 };
  const castle = (await call(OWNER, "POST", `${base}/ideas`, idea)).body;
  await call(OWNER, "POST", `${base}/days/2027-04-08/entries`, { kind: "visit", ideaId: castle.id });
  const { shareUrl } = (await call(OWNER, "POST", `${base}/sharing/link`)).body;
  const token = shareUrl.split("/").at(-1);
  const seen = async () => {
    const trip = (await call("", "GET", `/share/${token}`)).body;
    const day = (await call("", "GET", `/share/${token}/days/2027-04-08`)).body;
    const kml = await (await f.app.request(`/api${base}/export.kml`, f.as(OWNER))).text();
    return {
      destinations: trip.destinations.map((d: any) => d.localName).filter(Boolean),
      map: trip.visits[0].localName,
      day: day.items.find((i: any) => i.kind === "visit").entry.idea.localName,
      kml: kml.includes("大阪城"),
    };
  };
  expect(await seen()).toEqual({ destinations: [], map: null, day: null, kml: false });
  await call(OWNER, "PATCH", base, { localNames: ["ja"] });
  expect(await seen()).toEqual({ destinations: ["大阪"], map: "大阪城", day: "大阪城", kml: true });
  await call(OWNER, "PATCH", `${base}/ideas/${castle.id}`, { localNameHidden: true });
  expect(await seen()).toEqual({ destinations: ["大阪"], map: null, day: null, kml: false });
});

test("a new country's names and currency are offered; accepting sets them, turning down is remembered", async () => {
  const f = await routeFixture();
  const { call, base } = f;
  const offer = async () => (await call(OWNER, "GET", base)).body.suggestion;
  const answer = (countryCode: string, accept: boolean) =>
    call(OWNER, "POST", `${base}/suggestion`, { countryCode, accept });
  expect(await offer()).toBeNull();
  await call(OWNER, "PATCH", `${base}/destinations/${f.osakaD.id}`, { countryCode: "JP" });
  await call(OWNER, "PATCH", `${base}/destinations/${f.busanD.id}`, { countryCode: "KR" });
  expect(await offer()).toMatchObject({
    countryCode: "KR",
    language: "ko",
    currency: "KRW",
    wholeTrip: false,
  });
  expect((await answer("KR", false)).status).toBe(204);
  expect(await offer()).toMatchObject({ countryCode: "JP", destinations: [{ name: "Osaka" }] });
  await answer("JP", true);
  const { trip, destinations, suggestion } = (await call(OWNER, "GET", base)).body;
  expect(suggestion).toBeNull();
  expect(trip).toMatchObject({ localNames: ["ja"], currency: "EUR" });
  expect(destinations.map((d: any) => [d.name, d.currency])).toEqual([
    ["Busan", "EUR"],
    ["Osaka", "JPY"],
    ["Seoul", "EUR"],
  ]);
  // Switched off again by hand: no more offers for Japan.
  await call(OWNER, "PATCH", base, { localNames: [] });
  expect(await offer()).toBeNull();
});

test("with every Stop in one country, its currency goes on the Trip", async () => {
  const f = await routeFixture();
  for (const d of [f.seoulD, f.busanD, f.osakaD])
    await f.call(OWNER, "PATCH", `${f.base}/destinations/${d.id}`, { countryCode: "KR" });
  await f.call(OWNER, "POST", `${f.base}/suggestion`, { countryCode: "KR", accept: true });
  const { trip, destinations } = (await f.call(OWNER, "GET", f.base)).body;
  expect(trip).toMatchObject({ currency: "KRW", localNames: ["ko"] });
  expect(destinations.every((d: any) => d.own.currency === null && d.currency === "KRW")).toBe(true);
});

test("a person sees where they are signed in and signs a device out, but nobody else's", async () => {
  const t = makeApp({ E2E: "1" });
  const phone = await signIn(t, "ana@example.com");
  const laptop = await signIn(t, "ana@example.com");
  const ben = await signIn(t, "ben@example.com");
  const call = (cookie: string, path = "", method = "GET") =>
    t.app.request(`/api/me/devices${path}`, { method, headers: { cookie } });
  const devices = async (cookie: string) => (await call(cookie)).json();

  const mine = await devices(laptop.cookie);
  expect(mine).toHaveLength(2);
  expect(JSON.stringify(mine)).not.toContain("token");
  expect(await devices(ben.cookie)).toHaveLength(1);
  expect((await call(ben.cookie, `/${mine[0].id}`, "DELETE")).status).toBe(404);

  const session = await (
    await t.app.request("/api/auth/get-session", { headers: { cookie: phone.cookie } })
  ).json();
  expect((await call(laptop.cookie, `/${session.session.id}`, "DELETE")).status).toBe(204);
  expect((await call(phone.cookie)).status).toBe(401);
  expect(await devices(laptop.cookie)).toHaveLength(1);
});

test("nobody can list, rename or remove another person's passkeys", async () => {
  const t = makeApp({ E2E: "1" });
  const ana = await signIn(t, "ana@example.com");
  const ben = await signIn(t, "ben@example.com");
  t.db
    .insert(schema.passkey)
    .values({
      id: "pk",
      name: "Ana's laptop",
      publicKey: "secret-key",
      userId: ana.userId,
      credentialID: "c",
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
      transports: "internal,hybrid",
      createdAt: new Date("2026-05-01T10:00:00Z"),
    })
    .run();
  const list = async (cookie: string) =>
    (await t.app.request("/api/me/passkeys", { headers: { cookie } })).json();
  const send = (cookie: string, path: string, body: object) =>
    t.app.request(`/api/auth/passkey/${path}`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify(body),
    });
  const stored = () => t.db.select().from(schema.passkey).where(eq(schema.passkey.id, "pk")).get();

  expect(await list(ben.cookie)).toEqual([]);
  expect((await t.app.request("/api/me/passkeys")).status).toBe(401);
  expect((await send(ben.cookie, "update-passkey", { id: "pk", name: "Mine now" })).status).toBe(401);
  expect((await send(ben.cookie, "delete-passkey", { id: "pk" })).status).toBe(401);
  expect(stored()?.name).toBe("Ana's laptop");

  expect(await list(ana.cookie)).toEqual([
    {
      id: "pk",
      name: "Ana's laptop",
      createdAt: "2026-05-01T10:00:00.000Z",
      lastUsedAt: null,
      synced: true,
      transports: ["internal", "hybrid"],
    },
  ]);
  expect((await send(ana.cookie, "update-passkey", { id: "pk", name: "Old laptop" })).status).toBe(200);
  expect(stored()?.name).toBe("Old laptop");
  expect((await send(ana.cookie, "delete-passkey", { id: "pk" })).status).toBe(200);
  expect(stored()).toBeUndefined();
});

test("how the app looks belongs to the person: kept for them, not for others, and not an agent's to change", async () => {
  const t = makeApp({ E2E: "1" }, { agent: { kind: "agent" } });
  const [ana, ben] = [await signIn(t, "ana@example.com"), await signIn(t, "ben@example.com")];
  const look = async (id: string) => (await t.call(id, "GET", "/me/look")).body;
  expect(await look(ana.userId)).toEqual({ theme: "system", stopsLook: "monochrome" });
  await t.call(ana.userId, "PATCH", "/me/look", { theme: "dark" });
  const both = await t.call(ana.userId, "PATCH", "/me/look", { stopsLook: "coloured" });
  expect(both.body).toEqual({ theme: "dark", stopsLook: "coloured" });
  expect(await look(ana.userId)).toEqual(both.body);
  expect(await look(ben.userId)).toEqual({ theme: "system", stopsLook: "monochrome" });
  expect((await t.call(ana.userId, "PATCH", "/me/look", { theme: "pink" })).status).toBe(400);
  expect((await t.call("agent", "PATCH", "/me/look", { theme: "dark" })).status).toBe(403);
  expect((await t.app.request("/api/me/look")).status).toBe(401);
});
