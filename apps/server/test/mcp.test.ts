import { schema } from "@travelog/domain/db";
import { expect, test } from "bun:test";
import { CLIENT_IP_HEADER } from "../src/auth/auth.ts";
import { type FakePlace, fakePaperless, fakePlaces } from "../src/integrations/fakes.ts";
import { stackPlaces } from "../src/integrations/place-stack.ts";
import type { Integrations, SearchOptions } from "../src/integrations/types.ts";
import { makeApp } from "./helpers.ts";
import { ALL_SCOPES, connectAgent, mcpClient, signIn } from "./oauth.ts";

// MCP through the real /mcp endpoint, with tokens from the real OAuth flow (dynamic registration,
// authorize + PKCE, the consent POST the web consent page makes, code exchange).

const READ = "offline_access trips:read";

/** What T3 Code 0.1.17 sends to register, taken from its binary. */
const T3_REGISTRATION = {
  client_name: "T3 Code",
  redirect_uris: ["http://127.0.0.1:41873/callback"],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};
const WRITE = "offline_access trips:read trips:write";

async function setup(env: Record<string, string> = {}, integrations: Partial<Integrations> = {}) {
  const t = makeApp({ E2E: "1", ...env }, {}, integrations);
  const ana = await signIn(t, "ana@example.com", "Ana");
  const trip = (
    await t.call(ana.userId, "POST", "/trips", {
      name: "Korea",
      startDate: "2027-04-01",
      endDate: "2027-04-06",
    })
  ).body;
  const base = `/trips/${trip.id}`;
  const seoulD = (
    await t.call(ana.userId, "POST", `${base}/destinations`, { name: "Seoul", lat: 37.5665, lng: 126.978 })
  ).body;
  const busanD = (
    await t.call(ana.userId, "POST", `${base}/destinations`, { name: "Busan", lat: 35.1796, lng: 129.0756 })
  ).body;
  const seoul = (
    await t.call(ana.userId, "POST", `${base}/stops`, {
      destinationId: seoulD.id,
      arriveDate: "2027-04-01",
      departDate: "2027-04-04",
    })
  ).body;
  const busan = (
    await t.call(ana.userId, "POST", `${base}/stops`, {
      destinationId: busanD.id,
      arriveDate: "2027-04-04",
      departDate: "2027-04-06",
    })
  ).body;
  const leg = (await t.call(ana.userId, "POST", `${base}/legs`, { fromStopId: seoul.id, toStopId: busan.id }))
    .body;
  return { t, ana, trip, base, seoulD, seoul, busan, leg };
}

/** A tool's JSON result; fails the test on a tool error. */
async function call(
  client: Awaited<ReturnType<typeof mcpClient>>,
  name: string,
  args: Record<string, unknown>,
) {
  const res = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: { type: string; text: string }[];
  };
  if (res.isError) throw new Error(`${name}: ${res.content[0]?.text}`);
  return JSON.parse(res.content[0]!.text);
}

const ktx = {
  mode: "train",
  carrier: "Korail",
  number: "KTX 105",
  fromName: "Seoul Station",
  toName: "Busan Station",
  departDate: "2027-04-04",
  departTime: "09:00",
  departTz: "Asia/Seoul",
  arriveDate: "2027-04-04",
  arriveTime: "11:40",
  arriveTz: "Asia/Seoul",
  seat: "12A",
  bookingRef: "KR-555",
};

test("discovery: an unauthenticated /mcp call points to the resource and authorization server metadata", async () => {
  const { app } = makeApp();
  const res = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  expect(res.status).toBe(401);
  const challenge = res.headers.get("www-authenticate")!;
  expect(challenge).toContain(
    'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/mcp"',
  );
  expect(challenge).toContain(`scope="${ALL_SCOPES}"`);

  // Clients may also look at the root document.
  expect((await app.request("/.well-known/oauth-protected-resource")).status).toBe(200);
  const resource = await (await app.request("/.well-known/oauth-protected-resource/mcp")).json();
  expect(resource).toMatchObject({
    resource: "http://localhost:3000/mcp",
    authorization_servers: ["http://localhost:3000/api/auth"],
  });
  const server = await (await app.request("/.well-known/oauth-authorization-server/api/auth")).json();
  expect(server).toMatchObject({
    issuer: "http://localhost:3000/api/auth",
    authorization_endpoint: "http://localhost:3000/api/auth/oauth2/authorize",
    token_endpoint: "http://localhost:3000/api/auth/oauth2/token",
    registration_endpoint: "http://localhost:3000/api/auth/oauth2/register",
    code_challenge_methods_supported: ["S256"],
  });
});

test("a signed-out authorize request goes to the consent page, which handles sign-in first", async () => {
  const t = makeApp({ E2E: "1" });
  const reg = await t.app.request("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Claude",
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      token_endpoint_auth_method: "none",
    }),
  });
  const { client_id } = await reg.json();
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    scope: ALL_SCOPES,
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
    resource: "http://localhost:3000/mcp",
  });
  const res = await t.app.request(`/api/auth/oauth2/authorize?${query}`);
  expect(res.status).toBe(302);
  expect(new URL(res.headers.get("location")!, "http://x").pathname).toBe("/oauth/consent");
});

test("clients that register a loopback or app redirect without application_type are let in", async () => {
  const t = makeApp({ E2E: "1" });
  const register = (redirect_uris: string[]) =>
    t.app.request("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Agent", redirect_uris, token_endpoint_auth_method: "none" }),
    });
  // T3 Code 0.1.17, byte for byte: a random loopback port, no application_type.
  const t3 = await t.app.request("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(T3_REGISTRATION),
  });
  expect(t3.status).toBe(201);
  expect((await t3.json()).client_id).toBeTruthy();
  // Claude Code, Codex, Cursor, VS Code (loopback and its web redirect), claude.ai.
  for (const uris of [
    ["http://localhost:53682/callback"],
    ["http://127.0.0.1:53682/callback"],
    ["cursor://anysphere.cursor-retrieval/oauth/user-travelog/callback"],
    ["http://127.0.0.1:33418", "https://vscode.dev/redirect"],
    ["https://claude.ai/api/mcp/auth_callback"],
  ]) {
    const res = await register(uris);
    expect({ uris, status: res.status }).toEqual({ uris, status: 201 });
  }
  // A web redirect over plain http stays refused.
  expect((await register(["http://example.com/callback"])).status).toBe(400);

  // And the whole flow works with T3 Code's loopback redirect: authorize, consent, token, /mcp.
  const ana = await signIn(t, "ana@example.com", "Ana");
  const token = await connectAgent(t, ana.cookie, READ, "T3 Code", T3_REGISTRATION.redirect_uris[0]);
  const client = await mcpClient(t, token.access_token);
  expect(await call(client, "list_trips", {})).toEqual([]);
});

test("a client that asks for the scopes in the resource metadata stays connected by refreshing", async () => {
  const t = makeApp({ E2E: "1" });
  const ana = await signIn(t, "ana@example.com", "Ana");
  const resource = await (await t.app.request("/.well-known/oauth-protected-resource/mcp")).json();
  const scopes = resource.scopes_supported.join(" ");
  const redirect = T3_REGISTRATION.redirect_uris[0];
  const token = await connectAgent(t, ana.cookie, scopes, "T3 Code", redirect, scopes);
  expect(token.refresh_token).toBeTruthy();

  const res = await t.app.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: token.refresh_token!,
      client_id: token.clientId,
      resource: "http://localhost:3000/mcp",
    }),
  });
  expect(res.status).toBe(200);
  const refreshed = (await res.json()) as { access_token: string; refresh_token?: string };
  expect(refreshed.refresh_token).toBeTruthy();
  const client = await mcpClient(t, refreshed.access_token);
  expect(await call(client, "list_trips", {})).toEqual([]);
});

test("a client retrying its registration isn't locked out, though endless registering still is", async () => {
  const t = makeApp({ NODE_ENV: "production" });
  const register = (body: unknown) =>
    t.app.request("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json", [CLIENT_IP_HEADER]: "203.0.113.7" },
      body: JSON.stringify(body),
    });
  // A refused variant, then T3 Code's "Try again" a few times, as a person would click it.
  expect((await register({ ...T3_REGISTRATION, redirect_uris: ["http://example.com/cb"] })).status).toBe(400);
  for (let i = 0; i < 10; i++) expect((await register(T3_REGISTRATION)).status).toBe(201);
  // Thirty a minute from one address.
  for (let i = 0; i < 19; i++) await register(T3_REGISTRATION);
  expect((await register(T3_REGISTRATION)).status).toBe(429);
});

test("an agent reads and writes a Trip through MCP, and every change is recorded as made by it", async () => {
  const { t, ana, trip, base, seoul, leg } = await setup();
  const token = await connectAgent(t, ana.cookie, WRITE);
  expect(token.scope).toBe(WRITE);
  expect(token.refresh_token).toBeTruthy();
  const client = await mcpClient(t, token.access_token);

  expect(await call(client, "list_trips", {})).toEqual([
    { id: trip.id, name: "Korea", startDate: "2027-04-01", endDate: "2027-04-06", role: "owner" },
  ]);
  const overview = await call(client, "get_trip_overview", { tripId: trip.id });
  expect(overview.stops.map((s: any) => s.id)).toEqual([seoul.id, expect.any(String)]);

  // Bookings in: a confirmed train with its Segment, selected right away, and the hotel.
  const option = await call(client, "create_leg_option", {
    tripId: trip.id,
    legId: leg.id,
    title: "KTX 09:00",
    bookingStatus: "booked",
    price: 59800,
    currency: "KRW",
    select: true,
    segments: [ktx],
    idempotencyKey: "opt-1",
  });
  await call(client, "create_stay", {
    tripId: trip.id,
    stopId: seoul.id,
    name: "Hotel Myeongdong",
    checkInDate: "2027-04-01",
    checkOutDate: "2027-04-04",
    bookingStatus: "booked",
    idempotencyKey: "stay-1",
  });
  const detail = await call(client, "get_leg", { tripId: trip.id, legId: leg.id });
  expect(detail.selectedOptionId).toBe(option.id);
  expect(detail.options[0].segments[0]).toMatchObject({ number: "KTX 105", seat: "12A" });

  const stop = await call(client, "get_stop", { tripId: trip.id, stopId: seoul.id });
  expect(stop.stays.map((s: any) => s.name)).toEqual(["Hotel Myeongdong"]);
  expect(stop.departingLeg.id).toBe(leg.id);

  // The same data through REST, and the history names the agent.
  const changes = (await t.call(ana.userId, "GET", `${base}/changes`)).body;
  const byAgent = changes.filter((c: any) => c.actorType === "agent");
  expect(byAgent.map((c: any) => c.entity).sort()).toEqual(["leg", "legOption", "segment", "stay"]);
  expect(
    byAgent.every((c: any) => c.actorName === "Claude" && c.actorId === ana.userId && c.device === "mcp"),
  ).toBe(true);
});

test("an agent tags a Leg Option with a mode before anything is booked", async () => {
  const { t, ana, trip, leg } = await setup();
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  const option = await call(client, "create_leg_option", {
    tripId: trip.id,
    legId: leg.id,
    mode: "bus",
    idempotencyKey: "tag-1",
  });
  expect(option).toMatchObject({ title: "Bus", mode: "bus" });
  await call(client, "update_leg_option", {
    tripId: trip.id,
    legOptionId: option.id,
    mode: "train",
    idempotencyKey: "tag-2",
  });
  const overview = await call(client, "get_trip_overview", { tripId: trip.id });
  expect(overview.legs.find((l: any) => l.id === leg.id)).toMatchObject({
    modes: ["train"],
    selected: { mode: "train" },
  });
  // Nobody named it, so its title follows the mode, as it does in the app.
  const detail = await call(client, "get_leg", { tripId: trip.id, legId: leg.id });
  expect(detail.options[0]).toMatchObject({ title: "Train", mode: "train" });
});

test("an agent sends a Leg via a place, chooses one ride, and goes direct again", async () => {
  const { t, ana, trip } = await setup();
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  const legs = async () => (await call(client, "get_trip_overview", { tripId: trip.id })).legs;
  const { id: legId } = (await legs()).find((l: any) => l.fromStopId && l.toStopId);
  const of = { tripId: trip.id, legId };
  const via = { name: "Daejeon", lat: 36.35, lng: 127.38 };
  const { id: key } = await call(client, "add_stopover", { ...of, ...via, idempotencyKey: "via" });
  const ride = { from: null, to: key };
  await call(client, "create_leg_option", { ...of, mode: "bus", ride, select: true, idempotencyKey: "ride" });
  expect((await call(client, "get_leg", of)).rides).toMatchObject([
    { from: null, to: key, modes: ["bus"] },
    { from: key, to: null },
  ]);
  await call(client, "remove_stopover", { ...of, stopover: key, idempotencyKey: "direct" });
  expect((await call(client, "get_leg", of)).stopovers).toEqual([]);
});

test("a write tool with the same idempotencyKey runs once and returns the first result", async () => {
  const { t, ana, trip, seoulD } = await setup();
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  const args = { tripId: trip.id, destinationId: seoulD.id, name: "Gyeongbokgung", idempotencyKey: "idea-1" };
  const first = await call(client, "create_idea", args);
  const again = await call(client, "create_idea", args);
  expect(again).toEqual(first);
  const list = async () => (await call(client, "list_ideas", { tripId: trip.id })).areas;
  expect(await list()).toMatchObject([
    { area: "Seoul", place: { kind: "in" }, ideas: [{ name: "Gyeongbokgung" }] },
  ]);
  // A new key is a new write.
  await call(client, "create_idea", { ...args, idempotencyKey: "idea-2" });
  expect((await list())[0].ideas).toHaveLength(2);
});

test("a saved Idea far from every Stop is found and scheduled by its id on the Trip", async () => {
  const { t, ana, trip } = await setup();
  await t.call(ana.userId, "POST", "/ideas", { name: "Yellow tram", lat: 38.71, lng: -9.13 });
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  expect((await call(client, "list_ideas", { tripId: trip.id })).areas).toEqual([]);
  const { areas } = await call(client, "list_ideas", { tripId: trip.id, everywhere: true });
  expect(areas).toMatchObject([{ ideas: [{ name: "Yellow tram" }] }]);
  const patch = { tripId: trip.id, ideaId: areas[0].ideas[0].id, priority: "must", idempotencyKey: "tram" };
  expect(await call(client, "update_idea", patch)).toMatchObject({ name: "Yellow tram", priority: "must" });
});

test("a read-only grant has no write tools, and writing is refused", async () => {
  const { t, ana, trip } = await setup();
  const token = await connectAgent(t, ana.cookie, READ);
  const client = await mcpClient(t, token.access_token);
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  expect(names).toContain("get_day_plan");
  expect(names).not.toContain("create_todo");
  const res = await client.callTool({
    name: "create_todo",
    arguments: { tripId: trip.id, title: "Buy T-money", idempotencyKey: "todo-1" },
  });
  expect(res.isError).toBe(true);
  expect((await t.call(ana.userId, "GET", `/trips/${trip.id}/todos`)).body.manual).toEqual([]);
});

test("deleting is off unless the grant allows it", async () => {
  const { t, ana, trip } = await setup();
  const todo = (await t.call(ana.userId, "POST", `/trips/${trip.id}/todos`, { title: "Buy T-money" })).body;

  const writer = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  expect((await writer.listTools()).tools.map((tool) => tool.name)).not.toContain("delete_todo");
  const refused = await writer.callTool({
    name: "delete_todo",
    arguments: { tripId: trip.id, id: todo.id, idempotencyKey: "del-1" },
  });
  expect(refused.isError).toBe(true);
  expect((await t.call(ana.userId, "GET", `/trips/${trip.id}/todos`)).body.manual).toHaveLength(1);

  const deleter = await mcpClient(
    t,
    (await connectAgent(t, ana.cookie, ALL_SCOPES, "Claude Desktop")).access_token,
  );
  expect(
    await call(deleter, "delete_todo", { tripId: trip.id, id: todo.id, idempotencyKey: "del-1" }),
  ).toEqual({
    deleted: todo.id,
  });
  expect((await t.call(ana.userId, "GET", `/trips/${trip.id}/todos`)).body.manual).toEqual([]);
  const [last] = (await t.call(ana.userId, "GET", `/trips/${trip.id}/changes`)).body;
  expect(last).toMatchObject({
    entity: "todo",
    action: "delete",
    actorType: "agent",
    actorName: "Claude Desktop",
  });
});

test("delete_destination needs the delete grant, refuses while a Stop is there, then leaves its Ideas", async () => {
  const { t, ana, trip, base, seoulD } = await setup();
  const gyeongju = (
    await t.call(ana.userId, "POST", `${base}/destinations`, {
      name: "Gyeongju",
      timeZone: "Asia/Seoul",
    })
  ).body;
  await t.call(ana.userId, "POST", `${base}/ideas`, {
    name: "Bulguksa",
    destinationId: gyeongju.id,
  });
  const destinations = async () =>
    (await t.call(ana.userId, "GET", base)).body.destinations.map((d: any) => d.name).sort();

  const writer = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  expect((await writer.listTools()).tools.map((tool) => tool.name)).not.toContain("delete_destination");
  const notAllowed = await writer.callTool({
    name: "delete_destination",
    arguments: { tripId: trip.id, id: gyeongju.id, idempotencyKey: "del-1" },
  });
  expect(notAllowed.isError).toBe(true);

  const deleter = await mcpClient(t, (await connectAgent(t, ana.cookie, ALL_SCOPES)).access_token);
  const withStop = await deleter.callTool({
    name: "delete_destination",
    arguments: { tripId: trip.id, id: seoulD.id, idempotencyKey: "del-2" },
  });
  expect(withStop.isError).toBe(true);
  expect((withStop.content as { text: string }[])[0]!.text).toBe(
    "Remove the Stops at this Destination first",
  );
  expect(await destinations()).toEqual(["Busan", "Gyeongju", "Seoul"]);

  expect(
    await call(deleter, "delete_destination", {
      tripId: trip.id,
      id: gyeongju.id,
      idempotencyKey: "del-3",
    }),
  ).toEqual({ deleted: gyeongju.id });
  expect(await destinations()).toEqual(["Busan", "Seoul"]);
  const changes = (await t.call(ana.userId, "GET", `${base}/changes`)).body;
  expect(
    changes.filter((c: any) => c.actorType === "agent").map((c: any) => `${c.entity} ${c.action}`),
  ).toEqual(expect.arrayContaining(["idea update", "destination delete"]));
});

test("an agent only sees the Trips of the user who granted it", async () => {
  const { t, trip } = await setup();
  const bob = await signIn(t, "bob@example.com");
  const client = await mcpClient(t, (await connectAgent(t, bob.cookie, WRITE)).access_token);
  expect(await call(client, "list_trips", {})).toEqual([]);
  const res = await client.callTool({ name: "get_trip_overview", arguments: { tripId: trip.id } });
  expect(res.isError).toBe(true);
  expect((res.content as { text: string }[])[0]!.text).toBe("Trip not found");
});

test("Day Plans and the Inbox through MCP: triage an item into an Idea and schedule it", async () => {
  const { t, ana, trip, seoulD } = await setup();
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  const item = await call(client, "create_inbox_item", {
    tripId: trip.id,
    url: "https://example.com/gwangjang-market",
    title: "Gwangjang Market",
    destinationHintId: seoulD.id,
    idempotencyKey: "in-1",
  });
  const { idea } = await call(client, "convert_inbox_item", {
    tripId: trip.id,
    inboxItemId: item.id,
    category: "food",
    lat: 37.57,
    lng: 126.9996,
    idempotencyKey: "conv-1",
  });
  const visit = await call(client, "add_visit", {
    tripId: trip.id,
    date: "2027-04-02",
    ideaId: idea.id,
    anchorTime: "12:00",
    idempotencyKey: "visit-1",
  });
  const plan = await call(client, "get_day_plan", { tripId: trip.id, date: "2027-04-02" });
  expect(plan.items.find((i: any) => i.kind === "visit")).toMatchObject({ key: visit.id, anchor: "12:00" });
  expect((await call(client, "list_inbox", { tripId: trip.id }))[0].convertedIdeaId).toBe(idea.id);
});

test("on a plain-http LAN address the app runs without MCP", async () => {
  const { app } = makeApp({ BASE_URL: "http://192.168.1.20:3000" });
  expect((await app.request("/api/health")).status).toBe(200);
  expect((await app.request("/mcp", { method: "POST" })).status).toBe(404);
});

test("a Conflict lists its Visits, and an agent clears it with a Day Trip or by moving them", async () => {
  const { t, ana, trip, base, busan, leg } = await setup();
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, ALL_SCOPES)).access_token);
  const idea = (
    await t.call(ana.userId, "POST", `${base}/ideas`, { name: "Bukchon", lat: 37.5826, lng: 126.983 })
  ).body;
  const visit = await call(client, "add_visit", {
    tripId: trip.id,
    date: "2027-04-05",
    ideaId: idea.id,
    idempotencyKey: "v",
  });
  const conflict = async () =>
    (await call(client, "get_trip_overview", { tripId: trip.id })).todos.find((x: any) => x.conflict)
      ?.conflict;
  expect(await conflict()).toMatchObject({ entries: [{ id: visit.id }], moveTo: { date: "2027-04-02" } });

  const { fromDestinationId } = (await conflict()).dayTrip;
  const accept = { tripId: trip.id, ids: [visit.id] };
  await call(client, "accept_day_trip", { ...accept, fromDestinationId, idempotencyKey: "d" });
  expect(await conflict()).toBeUndefined();
  await call(client, "accept_day_trip", { ...accept, fromDestinationId: null, idempotencyKey: "r" });
  await call(client, "move_visits", {
    tripId: trip.id,
    ids: [visit.id],
    date: (await conflict()).moveTo.date,
    idempotencyKey: "m",
  });
  expect(await conflict()).toBeUndefined();

  await call(client, "create_leg_option", {
    tripId: trip.id,
    legId: leg.id,
    mode: "train",
    bookingStatus: "noBooking",
    idempotencyKey: "o",
  });
  const stop = await call(client, "get_stop", { tripId: trip.id, stopId: busan.id });
  expect(stop.arrivingLeg.options[0].bookingStatus).toBe("noBooking");
  expect(stop.todos.map((x: any) => x.key)).not.toContain(`leg-unbooked:${leg.id}`);
});

test("Documents: linked by the user of the Paperless only, their text read by any member", async () => {
  const paperless = fakePaperless([{ id: 7, title: "Rail ticket", text: "Car 4 Seat 12A" }]);
  const { t, ana, trip } = await setup({ PAPERLESS_USER: "ana@example.com" }, { paperless });
  const ben = await signIn(t, "ben@example.com", "Ben");
  t.db.insert(schema.tripMember).values({ tripId: trip.id, userId: ben.userId, role: "coeditor" }).run();
  const as = async (cookie: string) => mcpClient(t, (await connectAgent(t, cookie, WRITE)).access_token);
  const [anas, bens] = [await as(ana.cookie), await as(ben.cookie)];
  const args = {
    tripId: trip.id,
    ownerType: "trip",
    ownerId: trip.id,
    paperlessId: 7,
    idempotencyKey: "link-1",
  };
  expect(call(bens, "link_document", args)).rejects.toThrow("Only the person whose Paperless");
  const linked = await call(anas, "link_document", args);
  expect(await call(anas, "link_document", args)).toEqual(linked);

  expect(await call(bens, "list_documents", { tripId: trip.id })).toMatchObject([
    { id: linked.id, title: "Rail ticket", openUrl: null },
  ]);
  const read = await call(bens, "read_document", { tripId: trip.id, id: linked.id });
  expect(read).toEqual({ text: "Car 4 Seat 12A", cut: false });
  expect(call(bens, "read_document", { tripId: trip.id, id: "7" })).rejects.toThrow("not found");
});

/** tools/list straight through /mcp, for the status a client sees. */
const listTools = (t: ReturnType<typeof makeApp>, bearer: string) =>
  t.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });

test("an Agent token from Settings works on /mcp without OAuth, named and limited like a grant", async () => {
  const { t, ana, trip, base, seoul } = await setup();
  const made = await t.call(ana.userId, "POST", "/me/agent-tokens", {
    name: "Claude Code",
    access: "write",
    expiresInDays: null,
  });
  expect(made.status).toBe(201);
  const { token, id } = made.body;
  expect(token).toMatch(/^tlg_/);

  const client = await mcpClient(t, token);
  expect((await call(client, "list_trips", {})).map((x: any) => x.id)).toEqual([trip.id]);
  await call(client, "create_stay", {
    tripId: trip.id,
    stopId: seoul.id,
    name: "Hotel Myeongdong",
    checkInDate: "2027-04-01",
    checkOutDate: "2027-04-04",
    idempotencyKey: "stay-1",
  });
  const changes = (await t.call(ana.userId, "GET", `${base}/changes`)).body;
  expect(changes.find((c: any) => c.entity === "stay")).toMatchObject({
    actorType: "agent",
    actorName: "Claude Code",
    actorId: ana.userId,
    device: "mcp",
  });
  const tools = (await client.listTools()).tools.map((x) => x.name);
  expect(tools).toContain("create_stay");
  expect(tools).not.toContain("delete_stay");

  // The list never holds the secret, and says when it was last used.
  const list = (await t.call(ana.userId, "GET", "/me/agent-tokens")).body;
  expect(list).toEqual([
    {
      id,
      name: "Claude Code",
      start: token.slice(0, 8),
      access: "write",
      createdAt: expect.any(String),
      lastUsedAt: expect.any(String),
      expiresAt: null,
    },
  ]);
  expect(JSON.stringify(list)).not.toContain(token);

  // Revoked: refused like a bad OAuth token, which tells the client how to sign in instead.
  expect((await t.call(ana.userId, "DELETE", `/me/agent-tokens/${id}`)).status).toBe(204);
  const refused = await listTools(t, token);
  expect(refused.status).toBe(401);
  expect(refused.headers.get("www-authenticate")).toContain("resource_metadata=");
});

test("a read-only Agent token has no write tools; an expired or unknown one is refused", async () => {
  const { t, ana } = await setup();
  const read = (
    await t.call(ana.userId, "POST", "/me/agent-tokens", { name: "Codex", access: "read", expiresInDays: 30 })
  ).body;
  expect(read.expiresAt).not.toBeNull();
  const tools = (await (await mcpClient(t, read.token)).listTools()).tools;
  expect(tools.every((x) => x.annotations?.readOnlyHint)).toBe(true);

  t.db
    .update(schema.agentToken)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .run();
  expect((await listTools(t, read.token)).status).toBe(401);
  expect((await listTools(t, "tlg_made-up")).status).toBe(401);
});

test("an Agent token stops working once its person may no longer use Travelog, and only they see it", async () => {
  const t = makeApp({ E2E: "1", ALLOWED_EMAILS: "ana@example.com,ben@example.com" });
  const ana = await signIn(t, "ana@example.com", "Ana");
  const ben = await signIn(t, "ben@example.com", "Ben");
  const { token, id } = (
    await t.call(ana.userId, "POST", "/me/agent-tokens", {
      name: "Agent",
      access: "read",
      expiresInDays: null,
    })
  ).body;
  expect((await listTools(t, token)).status).toBe(200);

  expect((await t.call(ben.userId, "GET", "/me/agent-tokens")).body).toEqual([]);
  expect((await t.call(ben.userId, "DELETE", `/me/agent-tokens/${id}`)).status).toBe(404);

  // Told why, instead of a sign-in challenge it can't follow on a headless machine.
  const without = makeApp({ E2E: "1", ALLOWED_EMAILS: "ben@example.com" }, {}, {}, t.db);
  expect((await listTools(without, token)).status).toBe(403);
});

test("no Agent tokens are made where MCP is off", async () => {
  const t = makeApp({ BASE_URL: "http://travelog.lan:3000" });
  const res = await t.call("ana", "POST", "/me/agent-tokens", {
    name: "A",
    access: "read",
    expiresInDays: null,
  });
  expect(res.status).toBe(404);
});

/** Places the China tests find: two parks of one name far apart, and a town not in the city list. */
const CHINA_PLACES: FakePlace[] = [
  {
    ref: "google:beihai-beijing",
    name: "Beihai Park",
    localNames: { "zh-hans": "北海公园" },
    location: { lat: 39.9254, lng: 116.3889 },
    types: ["park"],
    primaryType: "park",
    address: "1 Wenjin St, Xicheng, Beijing",
  },
  {
    ref: "google:beihai-guangxi",
    name: "Beihai Park Square",
    location: { lat: 21.4811, lng: 109.1201 },
    types: ["park"],
    address: "Beihai, Guangxi",
  },
  {
    ref: "google:pingyao",
    name: "Pingyao",
    localNames: { "zh-CN": "平遥县" },
    location: { lat: 37.2018, lng: 112.1757 },
    types: ["locality"],
    countryCode: "CN",
  },
];

/** Everything after the start, through MCP alone: the agent's first and only way in. */
async function agentOnly(
  scopes = ALL_SCOPES,
  env: Record<string, string> = {},
  places = fakePlaces(CHINA_PLACES),
) {
  const t = makeApp({ E2E: "1", ...env }, {}, { places });
  const ana = await signIn(t, "ana@example.com", "Ana");
  const client = await mcpClient(t, (await connectAgent(t, ana.cookie, scopes)).access_token);
  let n = 0;
  /** A write with a fresh idempotencyKey. */
  const write = (name: string, args: Record<string, unknown>) =>
    call(client, name, { ...args, idempotencyKey: `${name}-${++n}` });
  return { t, ana, client, places, write };
}

test("an agent builds a multi-Stop Trip from nothing through MCP alone", async () => {
  const { t, ana, client, write } = await agentOnly();
  expect(await call(client, "list_trips", {})).toEqual([]);

  const trip = await write("create_trip", {
    name: "China",
    startDate: "2027-05-01",
    endDate: "2027-05-10",
    notes: "From the TREK plan",
  });
  const tripId = trip.id;

  // Destinations: one from the city list, one from a place suggestion that only has a ref.
  const [beijingCity] = (await call(client, "search_cities", { query: "Beijing" })).cities;
  expect(beijingCity).toMatchObject({
    country: "China",
    destination: { name: "Beijing", countryCode: "CN", timeZone: "Asia/Shanghai" },
  });
  const beijing = await write("create_destination", { tripId, ...beijingCity.destination });
  const pingyao = await write("create_destination", {
    tripId,
    name: "Pingyao",
    countryCode: "CN",
    placeRef: "google:pingyao",
  });
  expect(pingyao).toMatchObject({
    lat: 37.2018,
    timeZone: "Asia/Shanghai",
    localName: "平遥县",
    lang: "zh-Hans",
  });
  const [shanghaiCity] = (await call(client, "search_cities", { query: "Shanghai" })).cities;
  const shanghai = await write("create_destination", { tripId, ...shanghaiCity.destination });

  // Stops in route order; the Legs between them appear by themselves.
  const stop = (destinationId: string, arriveDate: string, departDate: string) =>
    write("create_stop", { tripId, destinationId, arriveDate, departDate });
  const b = (await stop(beijing.id, "2027-05-01", "2027-05-04")).stop;
  const p = (await stop(pingyao.id, "2027-05-04", "2027-05-06")).stop;
  const { stop: s, legs } = await stop(shanghai.id, "2027-05-06", "2027-05-10");
  expect(legs.map((l: any) => [l.fromStopId, l.toStopId])).toEqual([
    [null, b.id],
    [b.id, p.id],
    [p.id, s.id],
    [s.id, null],
  ]);
  await write("create_leg_option", { tripId, legId: legs[1].id, mode: "train", select: true });

  // Places: the right Beihai Park is the one near Beijing.
  const found = await call(client, "search_places", {
    query: "Beihai Park",
    tripId,
    destinationId: beijing.id,
  });
  const near = found.results.toSorted((x: any, y: any) => x.km - y.km);
  expect(near[0]).toMatchObject({ placeRef: "google:beihai-beijing", category: "park", city: "Beijing" });
  expect(near[1].km).toBeGreaterThan(1500);
  const beihai = await write("create_idea_from_place", {
    tripId,
    placeRef: near[0].placeRef,
    durationMin: 90,
  });
  expect(beihai).toMatchObject({ name: "Beihai Park", localName: "北海公园", category: "park" });

  // Many Ideas with their Visits in one call, then a day filled in order.
  const { ideas } = await write("create_ideas", {
    tripId,
    ideas: [
      {
        name: "Forbidden City",
        localName: "故宫",
        lat: 39.9163,
        lng: 116.3972,
        durationMin: 180,
        visits: [{ date: "2027-05-02", anchorTime: "08:30" }],
      },
      { name: "Pingyao Ancient City Wall", lat: 37.2, lng: 112.18, visits: [{ date: "2027-05-05" }] },
    ],
  });
  await write("add_to_day_plan", {
    tripId,
    date: "2027-05-02",
    entries: [
      { kind: "note", note: "Passport for the ticket check" },
      { kind: "visit", ideaId: beihai.id },
    ],
  });
  await write("update_day_settings", { tripId, date: "2027-05-02", title: "Imperial core on foot" });
  await write("update_day_settings", { tripId, date: "2027-05-03", title: "Great Wall" });
  await write("update_day_settings", { tripId, date: "2027-05-03", title: null });

  const plans = await call(client, "get_day_plans", { tripId, from: "2027-04-28", to: "2027-05-03" });
  expect(plans.map((d: any) => d.date)).toEqual(["2027-05-01", "2027-05-02", "2027-05-03"]);
  const day2 = plans[1];
  expect(plans.map((d: any) => d.settings.title)).toEqual([null, "Imperial core on foot", null]);
  expect(
    day2.items.filter((i: any) => i.kind === "visit" || i.kind === "note").map((i: any) => i.key),
  ).toEqual([ideas[0].visits[0].id, expect.any(String), expect.any(String)]);

  const overview = await call(client, "get_trip_overview", { tripId });
  expect(overview.trip).toMatchObject({ name: "China", notes: "From the TREK plan" });
  expect(overview.stops.map((x: any) => x.nights)).toEqual([3, 2, 4]);
  expect(overview.days.find((d: any) => d.date === "2027-05-05").visits).toBe(1);
  expect(overview.days.find((d: any) => d.date === "2027-05-02").title).toBe("Imperial core on foot");

  // The user sees it all in the app, made by the agent.
  const changes = (await t.call(ana.userId, "GET", `/trips/${tripId}/changes?limit=500`)).body;
  expect(changes.every((c: any) => c.actorType === "agent")).toBe(true);
  const page = await call(client, "list_changes", { tripId, byMe: true, limit: 3 });
  expect(page.changes).toHaveLength(3);
  const older = await call(client, "list_changes", { tripId, byMe: true, limit: 3, before: page.next });
  expect(older.changes[0].id).toBe(changes[3].id);
});

test("Stops through MCP: the Legs follow inserts, reorders and deletes; dates move with resize and set_stop_dates", async () => {
  const { client, write } = await agentOnly();
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-12",
  });
  const dest = async (name: string, lat: number, lng: number) =>
    (await write("create_destination", { tripId, name, lat, lng })).id;
  const [a, b, c] = [
    await dest("A", 39.9, 116.4),
    await dest("B", 34.3, 108.9),
    await dest("C", 31.2, 121.5),
  ];
  const s1 = (
    await write("create_stop", {
      tripId,
      destinationId: a,
      arriveDate: "2027-05-01",
      departDate: "2027-05-04",
    })
  ).stop;
  const s3 = (
    await write("create_stop", {
      tripId,
      destinationId: c,
      arriveDate: "2027-05-06",
      departDate: "2027-05-09",
    })
  ).stop;
  const pairs = (legs: any[]) => legs.map((l) => [l.fromStopId, l.toStopId]);
  const before = await call(client, "get_trip_overview", { tripId });
  const direct = before.legs.find((l: any) => l.fromStopId === s1.id && l.toStopId === s3.id);

  // Inserted between them: their empty Leg goes, two new ones come.
  const inserted = await write("create_stop", {
    tripId,
    destinationId: b,
    arriveDate: "2027-05-04",
    departDate: "2027-05-06",
    position: 1,
  });
  const s2 = inserted.stop;
  expect(pairs(inserted.legs)).toEqual([
    [null, s1.id],
    [s1.id, s2.id],
    [s2.id, s3.id],
    [s3.id, null],
  ]);
  expect(inserted.legs.map((l: any) => l.id)).not.toContain(direct.id);

  // One more night in A: shift moves B and C along.
  const resized = await write("resize_stop", { tripId, stopId: s1.id, nights: 4, mode: "shift" });
  expect(resized.stops.map((x: any) => [x.arriveDate, x.departDate])).toEqual([
    ["2027-05-01", "2027-05-05"],
    ["2027-05-05", "2027-05-07"],
    ["2027-05-07", "2027-05-10"],
  ]);
  // A booking says C starts on the 6th: B gives way, and it can be undone.
  const dated = await write("set_stop_dates", { tripId, stops: [{ id: s3.id, arriveDate: "2027-05-06" }] });
  expect(dated.stops.find((x: any) => x.id === s2.id).departDate).toBe("2027-05-06");
  await write("undo", { tripId, undoId: dated.undoId });
  const stops = async () => (await call(client, "get_trip_overview", { tripId })).stops;
  expect((await stops()).find((x: any) => x.id === s3.id).arriveDate).toBe("2027-05-07");

  // update_stop changes only that Stop.
  await write("update_stop", { tripId, stopId: s3.id, departDate: "2027-05-11" });
  expect((await stops()).map((x: any) => x.nights)).toEqual([4, 2, 4]);

  const reordered = await write("reorder_stops", { tripId, ids: [s1.id, s3.id, s2.id] });
  expect(pairs(reordered.legs)).toEqual([
    [null, s1.id],
    [s1.id, s3.id],
    [s3.id, s2.id],
    [s2.id, null],
  ]);

  const deleted = await write("delete_stop", { tripId, id: s3.id });
  expect(deleted.deleted).toBe(s3.id);
  expect(pairs(deleted.legs)).toEqual([
    [null, s1.id],
    [s1.id, s2.id],
    [s2.id, null],
  ]);
});

test("batch writes are all or none, and undo takes them back with the grant to delete", async () => {
  const { t, ana, client, write } = await agentOnly();
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-03",
  });
  const ideas = async () => (await t.call(ana.userId, "GET", `/trips/${tripId}/ideas`)).body;

  // A Visit outside the Trip spoils the whole batch.
  const bad = await client.callTool({
    name: "create_ideas",
    arguments: {
      tripId,
      ideas: [
        { name: "Temple of Heaven", lat: 39.88, lng: 116.41 },
        { name: "Summer Palace", lat: 40.0, lng: 116.27, visits: [{ date: "2027-06-01" }] },
      ],
      idempotencyKey: "bad",
    },
  });
  expect(bad.isError).toBe(true);
  expect(await ideas()).toEqual([]);

  const made = await write("create_ideas", {
    tripId,
    ideas: [
      { name: "Temple of Heaven", lat: 39.88, lng: 116.41, visits: [{ date: "2027-05-02" }] },
      { name: "Summer Palace", lat: 40.0, lng: 116.27 },
    ],
  });
  const kept = await write("create_idea", { tripId, name: "Mine", lat: 39.9, lng: 116.4 });
  await write("add_visit", { tripId, date: "2027-05-02", ideaId: kept.id });

  // Without the grant to delete, taking back what was added is refused.
  const writer = await mcpClient(t, (await connectAgent(t, ana.cookie, WRITE)).access_token);
  const refused = await writer.callTool({
    name: "undo",
    arguments: { tripId, undoId: made.undoId, idempotencyKey: "u" },
  });
  expect(refused.isError).toBe(true);
  expect(await ideas()).toHaveLength(3);

  await write("undo", { tripId, undoId: made.undoId });
  expect((await ideas()).map((i: any) => i.name)).toEqual(["Mine"]);
  const [plan] = await call(client, "get_day_plans", {
    tripId,
    from: "2027-05-02",
    to: "2027-05-02",
    detail: true,
  });
  expect(plan.items.filter((i: any) => i.kind === "visit")).toMatchObject([
    // The day closes the gap the taken-back Visit left.
    { entry: { idea: { name: "Mine" }, position: 0 } },
  ]);
});

test("an agent changes a Trip's dates with everything in it, and only an Owner's agent deletes it", async () => {
  const { t, ana, client, write } = await agentOnly();
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-05",
  });
  const { id: destinationId } = await write("create_destination", {
    tripId,
    name: "A",
    lat: 39.9,
    lng: 116.4,
  });
  const { stop } = await write("create_stop", {
    tripId,
    destinationId,
    arriveDate: "2027-05-01",
    departDate: "2027-05-05",
  });

  const refused = await client.callTool({
    name: "update_trip",
    arguments: { tripId, startDate: "2027-05-03", idempotencyKey: "x" },
  });
  expect(refused.isError).toBe(true);
  const moved = await write("update_trip", {
    tripId,
    startDate: "2027-05-03",
    moveEverything: true,
    notes: "Later",
  });
  expect(moved).toMatchObject({ startDate: "2027-05-03", endDate: "2027-05-07", notes: "Later" });
  const after = await call(client, "get_stop", { tripId, stopId: stop.id });
  expect([after.arriveDate, after.departDate]).toEqual(["2027-05-03", "2027-05-07"]);

  // A Co-editor's agent may not delete the Trip; the Owner's may.
  const ben = await signIn(t, "ben@example.com", "Ben");
  t.db.insert(schema.tripMember).values({ tripId, userId: ben.userId, role: "coeditor" }).run();
  const bens = await mcpClient(t, (await connectAgent(t, ben.cookie, ALL_SCOPES)).access_token);
  expect(call(bens, "delete_trip", { tripId, idempotencyKey: "d" })).rejects.toThrow("Only the Owner");
  expect(await write("delete_trip", { tripId })).toEqual({ deleted: tripId });
  expect(await call(client, "list_trips", {})).toEqual([]);
  expect((await t.call(ana.userId, "GET", `/trips/${tripId}`)).status).toBe(404);
});

test("an agent says how to get around in a city, and the Hops there follow", async () => {
  const { client, write } = await agentOnly();
  const trip = { name: "T", startDate: "2027-05-01", endDate: "2027-05-05", travelMode: "walk" };
  const created = await write("create_trip", trip);
  expect(created.travelMode).toBe("walk");
  const tripId = created.id;
  const beijing = { tripId, name: "Beijing", lat: 39.9042, lng: 116.4074 };
  const { id: destinationId } = await write("create_destination", beijing);
  await write("create_stop", { tripId, destinationId, arriveDate: "2027-05-01", departDate: "2027-05-05" });
  for (const [name, lat, lng] of [
    ["Temple of Heaven", 39.8822, 116.4066],
    ["Summer Palace", 39.9999, 116.2755],
  ] as const) {
    const idea = await write("create_idea", { tripId, name, lat, lng });
    await write("add_visit", { tripId, date: "2027-05-02", ideaId: idea.id });
  }
  const day = () => call(client, "get_day_plan", { tripId, date: "2027-05-02" });
  // 22 km is no walk.
  expect((await day()).items.at(-1).hop.mode).toBe("transit");
  await write("update_destination", { tripId, destinationId, travelMode: "taxi" });
  expect((await day()).items.at(-1).hop.mode).toBe("taxi");
  expect(await call(client, "get_destination", { tripId, destinationId })).toMatchObject({
    travelMode: "taxi",
    own: { travelMode: "taxi" },
  });
  expect(await write("update_destination", { tripId, destinationId, travelMode: null })).toMatchObject({
    travelMode: "walk",
    own: { travelMode: null },
  });
  // A setting of the Trip can be taken back.
  const { undoId } = await write("update_trip", { tripId, travelMode: "car" });
  expect((await day()).items.at(-1).hop.mode).toBe("car");
  await write("undo", { tripId, undoId });
  expect((await call(client, "get_trip_overview", { tripId })).trip.travelMode).toBe("walk");
});

test("the MCP server says which version of Travelog it is", async () => {
  const { client } = await agentOnly(READ, { TRAVELOG_VERSION: "2026.12.4" });
  expect(client.getServerVersion()).toMatchObject({ name: "travelog", version: "2026.12.4" });
});

test("undo after moving everything puts back the Trip's dates too, and refuses half of it", async () => {
  const { client, write } = await agentOnly();
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-05",
  });
  const { id: destinationId } = await write("create_destination", {
    tripId,
    name: "A",
    lat: 39.9,
    lng: 116.4,
  });
  const { stop } = await write("create_stop", {
    tripId,
    destinationId,
    arriveDate: "2027-05-01",
    departDate: "2027-05-05",
  });
  const idea = await write("create_idea", { tripId, name: "Hutong walk", lat: 39.94, lng: 116.4 });
  await write("add_visit", { tripId, date: "2027-05-02", ideaId: idea.id });
  const moved = await write("update_trip", { tripId, startDate: "2027-06-01", moveEverything: true });
  expect(moved).toMatchObject({ startDate: "2027-06-01", endDate: "2027-06-05" });

  // Without the Trip's own change, the Stop and Visit would go back to May outside a June Trip.
  const { changes } = await call(client, "list_changes", { tripId, limit: 10 });
  // The move's changes are the newest ones, back to the Visit added before it.
  const move = changes.slice(
    0,
    changes.findIndex((c: any) => c.action === "create"),
  );
  const partial = move.filter((c: any) => c.entity !== "trip");
  expect(partial.length).toBeGreaterThan(0);
  const refused = await client.callTool({
    name: "undo",
    arguments: { tripId, changes: partial.map((c: any) => c.id), idempotencyKey: "half" },
  });
  expect(refused.isError).toBe(true);
  expect((refused.content as { text: string }[])[0]!.text).toContain("changed since");

  await write("undo", { tripId, undoId: moved.undoId });
  const overview = await call(client, "get_trip_overview", { tripId });
  expect(overview.trip).toMatchObject({ startDate: "2027-05-01", endDate: "2027-05-05" });
  expect(overview.stops[0]).toMatchObject({ id: stop.id, arriveDate: "2027-05-01" });
  expect(overview.days.find((d: any) => d.date === "2027-05-02").visits).toBe(1);
});

test("undo refuses in words, not SQL, and never deletes what someone added since", async () => {
  const { t, ana, client, write } = await agentOnly();
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-03",
  });
  const kyoto = await write("create_destination", { tripId, name: "Kyoto", lat: 35.01, lng: 135.77 });
  const idea = await write("create_idea", { tripId, name: "Kinkaku-ji" });
  await write("update_idea", { tripId, ideaId: idea.id, destinationId: kyoto.id });
  await write("delete_destination", { tripId, id: kyoto.id });
  // Taking back the unpinning would point the Idea at a Destination that is gone.
  const { changes } = await call(client, "list_changes", { tripId, limit: 20 });
  const pin = changes.find((c: any) => c.entity === "idea" && c.fields.destinationId?.[0] === kyoto.id);
  const refused = await client.callTool({
    name: "undo",
    arguments: { tripId, changes: [pin.id], idempotencyKey: "pin" },
  });
  expect(refused.isError).toBe(true);
  expect((refused.content as { text: string }[])[0]!.text).toBe(
    "This can't be undone any more: the Trip has changed since then",
  );

  // A Visit Ana added to an Idea the agent made stays: undoing the batch is refused.
  const made = await write("create_ideas", {
    tripId,
    ideas: [{ name: "Fushimi Inari", lat: 34.97, lng: 135.77 }],
  });
  await t.call(ana.userId, "POST", `/trips/${tripId}/days/2027-05-02/entries`, {
    kind: "visit",
    ideaId: made.ideas[0].id,
  });
  const kept = await client.callTool({
    name: "undo",
    arguments: { tripId, undoId: made.undoId, idempotencyKey: "batch" },
  });
  expect(kept.isError).toBe(true);
  expect((await t.call(ana.userId, "GET", `/trips/${tripId}/ideas`)).body.map((i: any) => i.name)).toContain(
    "Fushimi Inari",
  );

  // Something that can't be undone says what it is.
  const added = changes.find((c: any) => c.entity === "destination" && c.action === "create");
  const named = await client.callTool({
    name: "undo",
    arguments: { tripId, changes: [added.id], idempotencyKey: "dest" },
  });
  expect((named.content as { text: string }[])[0]!.text).toBe(
    "Adding a Destination can't be undone: delete it instead",
  );
});

test("a retry while the first call still runs waits for it; a key used for other arguments is refused", async () => {
  // The place lookup waits until both calls are in.
  const gate = Promise.withResolvers<void>();
  const places = fakePlaces(CHINA_PLACES);
  const area = places.area.bind(places);
  places.area = async (...args) => (await gate.promise, area(...args));
  const { client, write } = await agentOnly(ALL_SCOPES, {}, places);
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-03",
  });
  const args = {
    tripId,
    name: "Pingyao",
    countryCode: "CN",
    placeRef: "google:pingyao",
    idempotencyKey: "same",
  };
  const first = call(client, "create_destination", args);
  const retry = call(client, "create_destination", args);
  // Lets the retry reach the server while the first still waits for the lookup.
  await new Promise((resolve) => setTimeout(resolve, 20));
  gate.resolve();
  const [a, b] = await Promise.all([first, retry]);
  expect(b).toEqual(a);
  const overview = await call(client, "get_trip_overview", { tripId });
  expect(overview.destinations.map((d: any) => d.name)).toEqual(["Pingyao"]);

  const other = await client.callTool({ name: "create_destination", arguments: { ...args, name: "Datong" } });
  expect(other.isError).toBe(true);
  expect((other.content as { text: string }[])[0]!.text).toContain("used for a different call");
});

test("tools say what they do to the Trip: hints, strict arguments", async () => {
  const { client, write } = await agentOnly();
  const { tools } = await client.listTools();
  const hints = (name: string) => tools.find((tool) => tool.name === name)!.annotations;
  expect(hints("get_trip_overview")).toMatchObject({ readOnlyHint: true, openWorldHint: false });
  expect(hints("search_places")).toMatchObject({ readOnlyHint: true, openWorldHint: true });
  expect(hints("create_ideas")).toMatchObject({
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: true,
  });
  expect(hints("undo")).toMatchObject({ destructiveHint: true });
  expect(hints("update_stop")).toMatchObject({ destructiveHint: true });
  expect(hints("delete_trip")).toMatchObject({ destructiveHint: true });
  // No client-made ids, and a misspelt argument is refused instead of ignored.
  expect(tools.find((tool) => tool.name === "create_stop")!.inputSchema.properties).not.toHaveProperty("id");
  const typo = await client.callTool({
    name: "create_trip",
    arguments: { name: "T", startDate: "2027-05-01", endDate: "2027-05-03", note: "x", idempotencyKey: "k" },
  });
  expect(typo.isError).toBe(true);
  expect(await call(client, "list_trips", {})).toEqual([]);
  await write("create_trip", { name: "T", startDate: "2027-05-01", endDate: "2027-05-03" });
});

test("Stops land in date order, place refs are checked and located, day ranges are checked", async () => {
  const { client, write } = await agentOnly();
  const { id: tripId } = await write("create_trip", {
    name: "T",
    startDate: "2027-05-01",
    endDate: "2027-05-09",
  });
  const dest = async (name: string, lat: number) =>
    (await write("create_destination", { tripId, name, lat, lng: 116 })).id;
  const late = (
    await write("create_stop", {
      tripId,
      destinationId: await dest("B", 35),
      arriveDate: "2027-05-05",
      departDate: "2027-05-09",
    })
  ).stop;
  const early = await write("create_stop", {
    tripId,
    destinationId: await dest("A", 39),
    arriveDate: "2027-05-01",
    departDate: "2027-05-05",
  });
  expect(early.legs.filter((l: any) => l.onRoute).map((l: any) => [l.fromStopId, l.toStopId])).toEqual([
    [null, early.stop.id],
    [early.stop.id, late.id],
    [late.id, null],
  ]);

  const unknown = await client.callTool({
    name: "create_idea",
    arguments: { tripId, name: "Somewhere", placeRef: "bogus:1", idempotencyKey: "bogus" },
  });
  expect(unknown.isError).toBe(true);
  const located = await write("create_idea", { tripId, name: "Beihai", placeRef: "google:beihai-beijing" });
  expect(located).toMatchObject({ lat: 39.9254, lng: 116.3889 });
  const fromLink = await write("create_idea_from_place", {
    tripId,
    url: "https://www.google.com/maps/place/Beihai+Park/@39.926801,116.395142,17z",
  });
  expect(fromLink).toMatchObject({ placeRef: "google:beihai-beijing", category: "park" });

  const tooMany = await client.callTool({
    name: "get_day_plans",
    arguments: { tripId, from: "2027-05-09", to: "2027-05-01" },
  });
  expect((tooMany.content as { text: string }[])[0]!.text).toBe("to comes before from");
  const outside = await client.callTool({
    name: "get_day_plans",
    arguments: { tripId, from: "2028-01-01", to: "2028-01-05" },
  });
  expect((outside.content as { text: string }[])[0]!.text).toBe(
    "The Trip runs from 2027-05-01 to 2027-05-09",
  );
});

test("an agent's searches may wait for their turn at the open source, someone typing may not", async () => {
  const open = fakePlaces(CHINA_PLACES);
  const asked: (SearchOptions | undefined)[] = [];
  const plain = fakePlaces(CHINA_PLACES);
  open.search = (query, near, options) => (asked.push(options), plain.search(query, near));
  open.autocomplete = (input, session, near, kind, source, options) => (
    asked.push(options),
    plain.autocomplete(input, session, near, kind, source)
  );
  const { t, ana, client, write } = await agentOnly(ALL_SCOPES, {}, { ...open, ...stackPlaces(open, null) });
  await call(client, "search_places", { query: "Beihai Park" });
  await call(client, "search_cities", { query: "Pingyao" });
  const trip = await write("create_trip", { name: "China", startDate: "2027-05-01", endDate: "2027-05-10" });
  const url = "https://www.google.com/maps/place/Beihai+Park/@39.926801,116.395142,17z";
  await write("create_idea_from_place", { tripId: trip.id, url });
  const typed = await t.app.request("/api/places/autocomplete?input=beihai&session=s", {
    headers: { cookie: ana.cookie },
  });
  expect(typed.status).toBe(200);
  expect(asked).toEqual([{ patient: true }, { patient: true }, { patient: true }, undefined]);
});
