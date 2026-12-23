import { describe, expect, test } from "bun:test";
import { OWNER, routeFixture } from "./route-fixture.ts";

// Fixing Conflicts from the To-do list: bulk writes that can be undone, Day Trips, and
// Legs that need no booking.

type Fixture = Awaited<ReturnType<typeof routeFixture>>;

const overview = async (f: Fixture) => (await f.call(OWNER, "GET", f.base)).body;
const entryConflicts = async (f: Fixture) =>
  (await overview(f)).todos.filter((t: any) => t.key.startsWith("entry-date:"));

type Spot = { lat: number; lng: number };

async function visit(f: Fixture, { lat, lng }: Spot, name: string, date: string, extra = {}) {
  const idea = (await f.call(OWNER, "POST", `${f.base}/ideas`, { name, lat, lng })).body;
  return (
    await f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, {
      kind: "visit",
      ideaId: idea.id,
      ...extra,
    })
  ).body;
}

/** The entries of a day as they are stored, in order. */
async function entries(f: Fixture, date: string) {
  const plan = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
  return plan.items.flatMap((i: any) => {
    if (!i.entry) return [];
    const { idea: _, updatedAt: _u, createdAt: _c, ...entry } = i.entry;
    return [entry];
  });
}

describe("bulk changes to Visits", () => {
  test("taking a group off its day is one write, and undo brings back order, times and fields", async () => {
    const f = await routeFixture();
    const date = "2027-04-09";
    const first = await visit(f, f.osakaD, "Osaka Castle", date);
    const a = await visit(f, f.busanD, "Jagalchi", date, { anchorTime: "10:00", durationMin: 45 });
    await visit(f, f.osakaD, "Dotonbori", date);
    const b = await visit(f, f.busanD, "Gamcheon", date, {
      note: "Take bus 2",
      price: 500,
      currency: "KRW",
    });
    const before = await entries(f, date);
    expect((await entryConflicts(f)).map((t: any) => t.title)).toEqual([
      "2 Busan Visits are on Fri 9 April, but you're in Osaka, 588 km away",
    ]);

    const headers = { "idempotency-key": "off-1" };
    const off = await f.call(OWNER, "POST", `${f.base}/entries/remove`, { ids: [a.id, b.id] }, headers);
    expect(off.body.removed).toBe(2);
    expect(await entryConflicts(f)).toEqual([]);
    expect((await entries(f, date)).map((e: any) => e.position)).toEqual([0, 1]);
    // A repeat after a lost answer gives the same answer, undo included.
    expect(await f.call(OWNER, "POST", `${f.base}/entries/remove`, { ids: [a.id, b.id] }, headers)).toEqual(
      off,
    );

    // Something else changed in between: it keeps its newer value.
    await f.call(OWNER, "PATCH", `${f.base}/entries/${first.id}`, { durationMin: 20 });
    expect((await f.call(OWNER, "POST", `${f.base}/undo`, { changes: off.body.undo })).status).toBe(204);
    before[0].durationMin = 20;
    expect(await entries(f, date)).toEqual(before);
  });

  test("moving a group keeps its order after the day's own Visits, and undo puts both days back", async () => {
    const f = await routeFixture();
    const note = { kind: "note", note: "Lunch by the water" };
    await f.call(OWNER, "POST", `${f.base}/days/2027-04-06/entries`, note);
    const a = await visit(f, f.busanD, "Jagalchi", "2027-04-09", { anchorTime: "10:00" });
    await visit(f, f.osakaD, "Dotonbori", "2027-04-09");
    const b = await visit(f, f.busanD, "Gamcheon", "2027-04-09");
    const [from, to] = [await entries(f, "2027-04-09"), await entries(f, "2027-04-06")];
    const moved = await f.call(OWNER, "POST", `${f.base}/entries/move`, {
      ids: [a.id, b.id],
      date: "2027-04-06",
    });
    expect((await entries(f, "2027-04-06")).map((e: any) => e.id).slice(1)).toEqual([a.id, b.id]);
    await f.call(OWNER, "POST", `${f.base}/undo`, { changes: moved.body.undo });
    expect(await entries(f, "2027-04-09")).toEqual(from);
    expect(await entries(f, "2027-04-06")).toEqual(to);
  });

  test("all or none: an unknown entry changes nothing, and undo refuses when an Idea is gone", async () => {
    const f = await routeFixture();
    const a = await visit(f, f.busanD, "Jagalchi", "2027-04-09");
    const ids = [a.id, "nope"];
    expect((await f.call(OWNER, "POST", `${f.base}/entries/remove`, { ids })).status).toBe(404);
    expect(await entries(f, "2027-04-09")).toHaveLength(1);
    const off = await f.call(OWNER, "POST", `${f.base}/entries/remove`, { ids: [a.id] });
    await f.call(OWNER, "DELETE", `${f.base}/ideas/${a.ideaId}`);
    const undo = await f.call(OWNER, "POST", `${f.base}/undo`, { changes: off.body.undo });
    expect(undo.status).toBe(409);
  });
});

describe("Stop dates from a Stay", () => {
  test("starting a Stop earlier takes the night from the one before; undo restores route and days", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", `${f.base}/stays/${f.osakaHotel.id}`, { checkInDate: "2027-04-06" });
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-06`, { notes: "Busan" });
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-07`, { notes: "Ferry" });
    const before = await overview(f);
    expect(before.todos.find((t: any) => t.key === `stay-dates:${f.osakaHotel.id}`).title).toBe(
      "Namba Inn is booked from 6 April, but the Stop in Osaka starts on 7 April",
    );
    const res = await f.call(OWNER, "PUT", `${f.base}/stops/dates`, {
      stops: [{ id: f.osaka.id, arriveDate: "2027-04-06" }],
    });
    expect(res.body.stops.map((s: any) => [s.arriveDate, s.departDate])).toEqual([
      ["2027-04-01", "2027-04-05"],
      ["2027-04-05", "2027-04-06"],
      ["2027-04-06", "2027-04-10"],
    ]);
    const notes = async (date: string) =>
      (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body.settings.notes;
    // The arrival day's plan moved onto a day that had notes: both are kept.
    expect(await notes("2027-04-06")).toBe("Busan\n\nFerry");
    await f.call(OWNER, "POST", `${f.base}/undo`, { changes: res.body.undo });
    expect(await overview(f)).toEqual(before);
    expect([await notes("2027-04-06"), await notes("2027-04-07")]).toEqual(["Busan", "Ferry"]);

    const refused = await f.call(OWNER, "PUT", `${f.base}/stops/dates`, {
      stops: [{ id: f.osaka.id, arriveDate: "2027-04-05" }],
    });
    expect(refused).toEqual({ status: 400, body: { error: "Busan would have no nights left" } });
  });
});

describe("Day Trips", () => {
  const HIROSHIMA = { lat: 34.3955, lng: 132.4536 };

  test("a Visit is only a Conflict beyond the Stop's reach, which the user can change", async () => {
    const f = await routeFixture();
    await visit(f, { lat: 34.685, lng: 135.843 }, "Nara Park", "2027-04-09");
    expect(await entryConflicts(f)).toEqual([]);
    const reach = (reachKm: number) =>
      f.call(OWNER, "PATCH", `${f.base}/destinations/${f.osakaD.id}`, { reachKm });
    expect((await reach(20)).body.reachKm).toBe(20);
    expect((await entryConflicts(f)).map((t: any) => t.title)).toEqual([
      "Nara Park is on Fri 9 April, but you're in Osaka, 31 km away",
    ]);
    await visit(f, HIROSHIMA, "Peace Park", "2027-04-09");
    await reach(300);
    expect(await entryConflicts(f)).toEqual([]);
    expect((await reach(-1)).status).toBe(400);
  });

  test("a far one can be accepted as a Day Trip, for as long as the route is there", async () => {
    const f = await routeFixture();
    const a = await visit(f, HIROSHIMA, "Peace Park", "2027-04-09");
    const [conflict] = await entryConflicts(f);
    expect(conflict.conflict).toMatchObject({
      moveTo: null,
      dayTrip: { fromDestinationId: f.osakaD.id, likely: true },
    });
    const accept = { ids: [a.id], fromDestinationId: conflict.conflict.dayTrip.fromDestinationId };
    const done = await f.call(OWNER, "POST", `${f.base}/entries/day-trip`, accept);
    expect(done.body.accepted).toBe(1);
    expect(await entryConflicts(f)).toEqual([]);
    // Another day in Osaka is as good; one in Seoul isn't.
    await f.call(OWNER, "POST", `${f.base}/entries/${a.id}/move`, { date: "2027-04-08" });
    expect(await entryConflicts(f)).toEqual([]);
    await f.call(OWNER, "POST", `${f.base}/entries/${a.id}/move`, { date: "2027-04-03" });
    expect(await entryConflicts(f)).toHaveLength(1);
    await f.call(OWNER, "POST", `${f.base}/entries/${a.id}/move`, { date: "2027-04-09" });
    await f.call(OWNER, "POST", `${f.base}/undo`, { changes: done.body.undo });
    expect(await entryConflicts(f)).toHaveLength(1);

    const unknown = { ids: [a.id], fromDestinationId: "nope" };
    expect((await f.call(OWNER, "POST", `${f.base}/entries/day-trip`, unknown)).status).toBe(404);
  });

  test("the overview names the Stopovers of a Leg, in the order of its Travel Day", async () => {
    const f = await routeFixture();
    // Seoul → Busan on 5 April: Gyeongju lies on the way, Suwon near Seoul, the station is no Stopover.
    const station = await visit(f, { lat: 35.798, lng: 129.139 }, "Singyeongju Station", "2027-04-05");
    const temple = await visit(f, { lat: 35.79, lng: 129.332 }, "Bulguksa", "2027-04-05");
    const fort = await visit(f, { lat: 37.287, lng: 127.012 }, "Hwaseong Fortress", "2027-04-05");
    expect(await entryConflicts(f)).toEqual([]);
    const legs = (await overview(f)).legs;
    expect(legs.find((l: any) => l.id === f.ktxLeg.id).stopovers).toMatchObject([
      { name: "Gyeongju", visits: [{ entryId: station.id }, { entryId: temple.id, name: "Bulguksa" }] },
      { name: "Hwaseong Fortress", visits: [{ entryId: fort.id, date: "2027-04-05" }] },
    ]);
    await f.call(OWNER, "DELETE", `${f.base}/entries/${temple.id}`);
    const after = (await overview(f)).legs.find((l: any) => l.id === f.ktxLeg.id).stopovers;
    expect(after.map((s: any) => s.name)).toEqual(["Hwaseong Fortress"]);
  });
});

describe("Ideas without their Destination", () => {
  test("deleting a Destination keeps its Ideas and their Visits in the Trip", async () => {
    const f = await routeFixture();
    const create = async (path: string, body: object) =>
      (await f.call(OWNER, "POST", `${f.base}/${path}`, body)).body;
    const gyeongju = await create("destinations", { name: "Gyeongju", lat: 35.856, lng: 129.225 });
    const bread = await create("ideas", { name: "Hwangnam bread", destinationId: gyeongju.id });
    const entry = await create("days/2027-04-06/entries", {
      kind: "visit",
      ideaId: bread.id,
      dayTripFromId: gyeongju.id,
    });
    expect((await f.call(OWNER, "DELETE", `${f.base}/destinations/${gyeongju.id}`)).status).toBe(204);
    const ideas = (await f.call(OWNER, "GET", `${f.base}/ideas`)).body;
    expect(ideas).toMatchObject([
      { name: "Hwangnam bread", destinationId: null, visits: [{ entryId: entry.id, dayNumber: 6 }] },
    ]);
    // Letting go of it is in the history, like any other change.
    const changes = (await f.call(OWNER, "GET", `${f.base}/changes`)).body;
    expect(changes.find((c: any) => c.entity === "idea" && c.action === "update").fields).toEqual({
      destinationId: [gyeongju.id, null],
    });
  });
});

test("a Leg Option that needs no booking clears the To-do; a booking later makes it booked", async () => {
  const f = await routeFixture();
  const legTodos = async () =>
    (await overview(f)).todos.filter((t: any) => t.link.id === f.ferryLeg.id).map((t: any) => t.title);
  const [option] = (await f.call(OWNER, "GET", `${f.base}/legs/${f.ferryLeg.id}`)).body.options;
  const path = `${f.base}/leg-options/${option.id}`;
  await f.call(OWNER, "PATCH", path, { mode: "ferry" });
  expect(await legTodos()).toEqual(["Book the ferry Busan → Osaka"]);
  expect((await f.call(OWNER, "PATCH", path, { bookingStatus: "noBooking" })).status).toBe(200);
  expect(await legTodos()).toEqual([]);

  const booking = {
    departDate: "2027-04-07",
    departTime: "15:00",
    arriveDate: "2027-04-07",
    arriveTime: "22:00",
  };
  // Times alone don't make it something to book again.
  const times = await f.call(OWNER, "PUT", `${path}/booking`, { ...booking, booked: false });
  expect(times.body.bookingStatus).toBe("noBooking");
  const booked = await f.call(OWNER, "PUT", `${path}/booking`, { ...booking, booked: true });
  expect(booked.body.bookingStatus).toBe("booked");

  // Only Leg Options have it.
  const stay = await f.call(OWNER, "PATCH", `${f.base}/stays/${f.osakaHotel.id}`, {
    bookingStatus: "noBooking",
  });
  expect(stay.status).toBe(400);
});
