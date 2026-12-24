import { schema } from "@travelog/domain/db";
import { expect, test } from "bun:test";
import { CLIENT_IP_HEADER } from "../src/auth/auth.ts";
import { fakePaperless } from "../src/integrations/fakes.ts";
import type { Integrations } from "../src/integrations/types.ts";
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
