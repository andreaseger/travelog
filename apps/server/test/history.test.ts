import { expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";

const newTrip = { name: "Korea → Japan", startDate: "2027-04-01", endDate: "2027-05-20" };

test("a repeated write with the same Idempotency-Key returns the first response and writes once", async () => {
  const t = makeApp();
  const headers = { "idempotency-key": "create-trip-1" };
  const first = await t.call("alice", "POST", "/trips", newTrip, headers);
  const res = await t.app.request(
    "/api/trips",
    t.as("alice", { method: "POST", headers, body: JSON.stringify(newTrip) }),
  );
  expect(res.status).toBe(201);
  expect(res.headers.get("idempotent-replayed")).toBe("true");
  expect(await res.json()).toEqual(first.body);
  expect((await t.call("alice", "GET", "/trips")).body).toHaveLength(1);

  // Keys are scoped to the principal: the same key from someone else is a new write.
  await t.call("bob", "POST", "/trips", newTrip, headers);
  expect((await t.call("bob", "GET", "/trips")).body).toHaveLength(1);

  // And to the endpoint: the same key on another one doesn't replay the Trip.
  const dest = await t.call(
    "alice",
    "POST",
    `/trips/${first.body.id}/destinations`,
    { name: "Seoul", timeZone: "Asia/Seoul" },
    headers,
  );
  expect(dest).toMatchObject({ status: 201, body: { name: "Seoul" } });
});

test("PATCH changes only the fields sent, and every write is in the history with its actor", async () => {
  const t = makeApp({}, { claude: { kind: "agent", name: "Claude", device: "mcp" } });
  const trip = (await t.call("alice", "POST", "/trips", newTrip)).body;
  const base = `/trips/${trip.id}`;
  const seoul = (
    await t.call("alice", "POST", `${base}/destinations`, { name: "Seoul", timeZone: "Asia/Seoul" })
  ).body;
  // Two devices edit different fields; neither loses the other's change.
  await t.call("alice", "PATCH", `${base}/destinations/${seoul.id}`, { notes: "T-money card" });
  await t.call("alice", "PATCH", `${base}/destinations/${seoul.id}`, { localName: "서울" });
  const { db } = t;
  db.$client.run("INSERT INTO trip_member (trip_id, user_id, role) VALUES (?, 'claude', 'coeditor')", [
    trip.id,
  ]);
  const renamed = await t.call("claude", "PATCH", base, { name: "Korea & Japan" });
  expect(renamed.body).toMatchObject({ name: "Korea & Japan", startDate: "2027-04-01", notes: "" });
  // A patch that changes nothing records nothing.
  await t.call("alice", "PATCH", base, { name: "Korea & Japan" });

  const dest = (await t.call("alice", "GET", `${base}/destinations/${seoul.id}`)).body;
  expect(dest).toMatchObject({ name: "Seoul", notes: "T-money card", localName: "서울" });

  const history = (await t.call("alice", "GET", `${base}/changes`)).body;
  expect(history.map((c: any) => [c.entity, c.action, c.actorType, c.actorName])).toEqual([
    ["trip", "update", "agent", "Claude"],
    ["destination", "update", "user", "alice"],
    ["destination", "update", "user", "alice"],
    ["destination", "create", "user", "alice"],
    ["trip", "create", "user", "alice"],
  ]);
  expect(history[0]).toMatchObject({ device: "mcp", fields: { name: ["Korea → Japan", "Korea & Japan"] } });
  expect(history[1].fields).toEqual({ localName: [null, "서울"] });
});

test("deleting a Trip deletes its history: a new Trip with the same id starts clean", async () => {
  const t = makeApp();
  const trip = (await t.call("alice", "POST", "/trips", { ...newTrip, id: "trip-1" })).body;
  await t.call("alice", "PATCH", `/trips/${trip.id}`, { notes: "Old plans" });
  expect((await t.call("alice", "DELETE", `/trips/${trip.id}`)).status).toBe(204);

  await t.call("mallory", "POST", "/trips", { ...newTrip, id: "trip-1" });
  const history = (await t.call("mallory", "GET", "/trips/trip-1/changes")).body;
  expect(history.map((c: any) => [c.entity, c.action, c.actorName])).toEqual([["trip", "create", "mallory"]]);
});
