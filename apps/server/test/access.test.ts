import { schema } from "@travelog/domain/db";
import { expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";

async function tripOf(t: ReturnType<typeof makeApp>, userId: string) {
  return (
    await t.call(userId, "POST", "/trips", { name: "Trip", startDate: "2027-04-01", endDate: "2027-04-03" })
  ).body;
}

test("anonymous requests to Trips are rejected with 401", async () => {
  const { app } = makeApp();
  expect((await app.request("/api/trips")).status).toBe(401);
});

test("a Trip is invisible to non-members: reads and writes are 404", async () => {
  const t = makeApp();
  const trip = await tripOf(t, "alice");
  expect((await t.call("bob", "GET", "/trips")).body).toEqual([]);
  expect((await t.call("bob", "GET", `/trips/${trip.id}`)).status).toBe(404);
  expect((await t.call("bob", "PATCH", `/trips/${trip.id}`, { name: "Mine" })).status).toBe(404);
  expect(
    (await t.call("bob", "POST", `/trips/${trip.id}/destinations`, { name: "X", timeZone: "UTC" })).status,
  ).toBe(404);
  expect((await t.call("bob", "DELETE", `/trips/${trip.id}`)).status).toBe(404);
  // Ids from another Trip are not found either.
  const other = await tripOf(t, "bob");
  const dest = (
    await t.call("alice", "POST", `/trips/${trip.id}/destinations`, { name: "Seoul", timeZone: "Asia/Seoul" })
  ).body;
  expect(
    (await t.call("bob", "PATCH", `/trips/${other.id}/destinations/${dest.id}`, { name: "Busan" })).status,
  ).toBe(404);
});

test("a Co-editor has the same edit rights as the Owner, but can't delete the Trip", async () => {
  const t = makeApp();
  const trip = await tripOf(t, "alice");
  t.db.insert(schema.tripMember).values({ tripId: trip.id, userId: "carol", role: "coeditor" }).run();
  expect((await t.call("carol", "GET", "/trips")).body).toEqual([
    {
      id: trip.id,
      name: "Trip",
      startDate: "2027-04-01",
      endDate: "2027-04-03",
      role: "coeditor",
      stops: [],
      picture: null,
    },
  ]);
  expect((await t.call("carol", "PATCH", `/trips/${trip.id}`, { notes: "Bring adapters" })).status).toBe(200);
  expect((await t.call("carol", "DELETE", `/trips/${trip.id}`)).status).toBe(403);
  expect((await t.call("carol", "GET", `/trips/${trip.id}`)).status).toBe(200);
  expect((await t.call("alice", "DELETE", `/trips/${trip.id}`)).status).toBe(204);
});

test("a read-only principal can't write, and one without delete rights can't delete", async () => {
  const t = makeApp(
    {},
    { reader: { canWrite: false, canDelete: false }, agent: { kind: "agent", canDelete: false } },
  );
  const trip = await tripOf(t, "agent");
  t.db.insert(schema.tripMember).values({ tripId: trip.id, userId: "reader", role: "coeditor" }).run();
  expect((await t.call("reader", "GET", `/trips/${trip.id}`)).status).toBe(200);
  expect((await t.call("reader", "PATCH", `/trips/${trip.id}`, { name: "x" })).status).toBe(403);
  expect(
    (await t.call("reader", "POST", "/trips", { name: "x", startDate: "2027-01-01", endDate: "2027-01-02" }))
      .status,
  ).toBe(403);
  expect((await t.call("agent", "PATCH", `/trips/${trip.id}`, { name: "Renamed" })).status).toBe(200);
  expect((await t.call("agent", "DELETE", `/trips/${trip.id}`)).status).toBe(403);
});
