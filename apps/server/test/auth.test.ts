import { expect, test } from "bun:test";
import { sessionPrincipal } from "../src/auth/auth.ts";
import { loadConfig } from "../src/config.ts";
import { makeApp } from "./helpers.ts";
import { ALL_SCOPES, connectAgent, signIn } from "./oauth.ts";

const ORIGIN = "http://localhost:3000";

/** The `name=value` pairs of a response's Set-Cookie headers, ready for a Cookie header. */
function cookiesOf(res: Response) {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

function requestLink(app: ReturnType<typeof makeApp>["app"], email: string) {
  return app.request("/api/auth/sign-in/magic-link", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, callbackURL: "/" }),
  });
}

test("a magic link signs in: mail, open the link, session cookie, /api/me", async () => {
  const { app, outbox } = makeApp();
  const sent = await requestLink(app, "ana@example.com");
  expect(sent.status).toBe(200);
  expect(outbox).toHaveLength(1);
  expect(outbox[0]!.to).toBe("ana@example.com");
  const link = outbox[0]!.text.match(/https?:\/\/\S+/)![0];
  expect(link.startsWith(`${ORIGIN}/api/auth/magic-link/verify?token=`)).toBe(true);

  const opened = await app.request(link.replace(ORIGIN, ""));
  expect(opened.status).toBe(302);
  expect(opened.headers.get("location")).toBe(`${ORIGIN}/`);
  const cookie = cookiesOf(opened);
  expect(cookie).toContain("better-auth.session_token=");

  const me = await app.request("/api/me", { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toMatchObject({ kind: "user", name: "ana", email: "ana@example.com" });

  // A link works once.
  const again = await app.request(link.replace(ORIGIN, ""));
  expect(again.headers.get("location")).toContain("error=INVALID_TOKEN");
});

test("/api/me is 401 without a session", async () => {
  const { app } = makeApp();
  const res = await app.request("/api/me");
  expect(res.status).toBe(401);
});

test("the session principal is null without a cookie or with a bad one", async () => {
  const { auth, db, config } = makeApp();
  const resolve = sessionPrincipal(auth, { db, config });
  expect(await resolve(new Request(`${ORIGIN}/api/me`))).toBeNull();
  const forged = new Request(`${ORIGIN}/api/me`, { headers: { cookie: "better-auth.session_token=nope.x" } });
  expect(await resolve(forged)).toBeNull();
});

test("ALLOWED_EMAILS: listed addresses get a link, others are refused and get no mail", async () => {
  const { app, outbox } = makeApp({ ALLOWED_EMAILS: "ana@example.com, Ben@Example.com" });
  expect((await requestLink(app, "ben@example.com")).status).toBe(200);
  const refused = await requestLink(app, "eve@example.com");
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ code: "EMAIL_NOT_ALLOWED" });
  expect(outbox.map((m) => m.to)).toEqual(["ben@example.com"]);
});

test("ALLOWED_EMAILS also blocks creating other users (test login included)", async () => {
  const { app } = makeApp({ ALLOWED_EMAILS: "ana@example.com", E2E: "1" });
  const res = await app.request("/api/test/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "eve@example.com" }),
  });
  expect(res.status).toBe(403);
});

test("ALLOWED_EMAILS: taken off the list, an Owner loses sessions, sign-in and MCP; a Co-editor keeps access", async () => {
  const t = makeApp({ ALLOWED_EMAILS: "ana@example.com, ben@example.com", E2E: "1" });
  const ana = await signIn(t, "ana@example.com");
  const ben = await signIn(t, "ben@example.com");
  const trip = (
    await t.call(ana.userId, "POST", "/trips", {
      name: "Japan",
      startDate: "2027-04-01",
      endDate: "2027-04-03",
    })
  ).body;
  await t.call(ana.userId, "POST", `/trips/${trip.id}/sharing/members`, { email: "ben@example.com" });
  const agent = await connectAgent(t, ana.cookie, ALL_SCOPES);

  // The operator takes both off the list (what a restart with a new ALLOWED_EMAILS does).
  t.config.ALLOWED_EMAILS.splice(0, Infinity, "someone@example.com");

  const me = (cookie: string) => t.app.request("/api/me", { headers: { cookie } });
  expect((await me(ana.cookie)).status).toBe(401);
  const session = await t.app.request("/api/auth/get-session", { headers: { cookie: ana.cookie } });
  expect(await session.json()).toBeNull();
  expect((await requestLink(t.app, "ana@example.com")).status).toBe(403);
  const again = await t.app.request("/api/test/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ana@example.com" }),
  });
  expect(again.status).toBe(403);
  const mcp = await t.app.request("/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${agent.access_token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  expect(mcp.status).toBe(403);
  const refresh = await t.app.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: agent.refresh_token!,
      client_id: agent.clientId,
      resource: `${ORIGIN}/mcp`,
    }),
  });
  expect(refresh.status).toBe(400);
  expect(await refresh.json()).toMatchObject({ error: "invalid_grant" });

  // Ben is a Co-editor of Ana's Trip: that alone keeps him in.
  expect((await me(ben.cookie)).status).toBe(200);
  expect((await requestLink(t.app, "ben@example.com")).status).toBe(200);
});

test("POST /api/test/login signs in when E2E=1, reusing the user on the next login", async () => {
  const { app } = makeApp({ E2E: "1" });
  const login = (name?: string) =>
    app.request("/api/test/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ana@example.com", name }),
    });
  const first = await login("Ana");
  expect(first.status).toBe(200);
  const me = await app.request("/api/me", { headers: { cookie: cookiesOf(first) } });
  expect(await me.json()).toMatchObject({ name: "Ana", email: "ana@example.com" });
  const second = await login();
  expect((await second.json()).id).toBe((await first.clone().json()).id);
});

test("POST /api/test/seed gives the signed-in user the demo Trip, under way today", async () => {
  const { app } = makeApp({ E2E: "1" });
  const login = await app.request("/api/test/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ana@example.com" }),
  });
  const cookie = cookiesOf(login);
  const seeded = await app.request("/api/test/seed", { method: "POST", headers: { cookie } });
  expect(seeded.status).toBe(201);
  const { tripId, startDate, endDate, today } = await seeded.json();
  expect(startDate < today && today < endDate).toBe(true);
  const overview = await app.request(`/api/trips/${tripId}`, { headers: { cookie } });
  expect(overview.status).toBe(200);
  expect((await overview.json()).stops.length).toBeGreaterThan(3);
});

test("the test login does not exist without E2E=1", async () => {
  const { app } = makeApp();
  for (const path of ["/api/test/login", "/api/test/seed", "/api/auth/e2e/login"]) {
    const res = await app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: "ana@example.com" }),
    });
    expect(res.status).toBe(404);
  }
});

test("behind a TLS proxy (https BASE_URL) the session cookie is Secure and still works over plain http", async () => {
  const { app, outbox } = makeApp({
    BASE_URL: "https://travelog.example.com",
    AUTH_SECRET: "a-real-secret-for-this-test-0123456789",
  });
  // The proxy forwards to the app over plain http; the browser's origin is the public one.
  await app.request("http://travelog:3000/api/auth/sign-in/magic-link", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://travelog.example.com" },
    body: JSON.stringify({ email: "ana@example.com", callbackURL: "/" }),
  });
  const link = new URL(outbox[0]!.text.match(/https?:\/\/\S+/)![0]);
  const opened = await app.request(`http://travelog:3000${link.pathname}${link.search}`);
  const setCookie = opened.headers.getSetCookie().join("\n");
  expect(setCookie).toContain("__Secure-better-auth.session_token=");
  expect(setCookie).toContain("Secure");
  const me = await app.request("http://travelog:3000/api/me", { headers: { cookie: cookiesOf(opened) } });
  expect(me.status).toBe(200);
});

test("an https BASE_URL refuses to start with the dev AUTH_SECRET", () => {
  expect(() => loadConfig({ BASE_URL: "https://travelog.example.com" })).toThrow(/AUTH_SECRET/);
});

test("E2E=1 refuses to start in production or on an https BASE_URL", () => {
  const secret = "a-real-secret-for-this-test-0123456789";
  expect(() => loadConfig({ E2E: "1", NODE_ENV: "production" })).toThrow(/E2E/);
  expect(() =>
    loadConfig({ E2E: "1", BASE_URL: "https://travelog.example.com", AUTH_SECRET: secret }),
  ).toThrow(/E2E/);
  expect(loadConfig({ E2E: "1" }).E2E).toBe(true);
});

test("DEV_LOGIN signs in that one email with a click, whatever the client sends", async () => {
  const { app } = makeApp({ DEV_LOGIN: "Dev@example.com" });
  expect(await (await app.request("/api/config")).json()).toMatchObject({ devLogin: "dev@example.com" });
  const post = (path: string) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: "ana@example.com" }),
    });
  const res = await post("/api/dev/login");
  expect(res.status).toBe(200);
  const me = await app.request("/api/me", { headers: { cookie: cookiesOf(res) } });
  expect(await me.json()).toMatchObject({ email: "dev@example.com" });
  // The shortcuts that take any email stay off.
  expect((await post("/api/test/login")).status).toBe(404);
  expect((await post("/api/auth/e2e/login")).status).toBe(404);
});

test("the dev login does not exist without DEV_LOGIN, and is refused in production or on https", async () => {
  const { app } = makeApp();
  expect((await app.request("/api/dev/login", { method: "POST" })).status).toBe(404);
  expect(loadConfig({ DEV_LOGIN: "" }).DEV_LOGIN).toBeUndefined();
  const DEV_LOGIN = "dev@example.com";
  expect(() => loadConfig({ DEV_LOGIN, NODE_ENV: "production" })).toThrow(/DEV_LOGIN/);
  expect(() =>
    loadConfig({
      DEV_LOGIN,
      BASE_URL: "https://travelog.example.com",
      AUTH_SECRET: "a-real-secret-for-this-test-0123456789",
    }),
  ).toThrow(/DEV_LOGIN/);
});
