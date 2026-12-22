import { describe, expect, test } from "bun:test";
import { OWNER, routeFixture } from "./route-fixture.ts";

// Fixing Conflicts from the To-do list: bulk writes that can be undone, Day Trips on a date, and
// Legs that need no booking.

type Fixture = Awaited<ReturnType<typeof routeFixture>>;

const overview = async (f: Fixture) => (await f.call(OWNER, "GET", f.base)).body;
const entryConflicts = async (f: Fixture) =>
  (await overview(f)).todos.filter((t: any) => t.key.startsWith("entry-date:"));

async function visit(f: Fixture, destinationId: string, name: string, date: string, extra = {}) {
  const idea = (await f.call(OWNER, "POST", `${f.base}/destinations/${destinationId}/ideas`, { name })).body;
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
    const first = await visit(f, f.osakaD.id, "Osaka Castle", date);
    const a = await visit(f, f.busanD.id, "Jagalchi", date, { anchorTime: "10:00", durationMin: 45 });
    await visit(f, f.osakaD.id, "Dotonbori", date);
    const b = await visit(f, f.busanD.id, "Gamcheon", date, {
      note: "Take bus 2",
      price: 500,
      currency: "KRW",
    });
    const before = await entries(f, date);
    expect((await entryConflicts(f)).map((t: any) => t.title)).toEqual([
      "2 Busan Visits are on Fri 9 April, but you're in Osaka",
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
    const a = await visit(f, f.busanD.id, "Jagalchi", "2027-04-09", { anchorTime: "10:00" });
    await visit(f, f.osakaD.id, "Dotonbori", "2027-04-09");
    const b = await visit(f, f.busanD.id, "Gamcheon", "2027-04-09");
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
    const a = await visit(f, f.busanD.id, "Jagalchi", "2027-04-09");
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

describe("Day Trips to a city with its own Stop", () => {
  test("its Visits belong on that day until the Day Trip is removed", async () => {
    const f = await routeFixture();
    await visit(f, f.busanD.id, "Jagalchi", "2027-04-09");
    const add = () =>
      f.call(OWNER, "POST", `${f.base}/days/2027-04-09/day-trips`, { destinationId: f.busanD.id });
    const trip = (await add()).body;
    // Marking it twice is the same Day Trip.
    expect((await add()).body).toEqual(trip);
    expect((await overview(f)).dayTrips).toEqual([
      { id: trip.id, date: "2027-04-09", destinationId: f.busanD.id },
    ]);
    // Visits added later fit as well.
    await visit(f, f.busanD.id, "Gamcheon", "2027-04-09");
    expect(await entryConflicts(f)).toEqual([]);
    expect((await f.call(OWNER, "GET", `${f.base}/days/2027-04-09`)).body.dayTrips).toEqual([
      { id: trip.id, destinationId: f.busanD.id, name: "Busan" },
    ]);
    await f.call(OWNER, "DELETE", `${f.base}/day-trips/${trip.id}`);
    expect((await entryConflicts(f))[0].conflict.entries).toHaveLength(2);

    const own = await f.call(OWNER, "POST", `${f.base}/days/2027-04-06/day-trips`, {
      destinationId: f.busanD.id,
    });
    expect(own.status).toBe(400);
  });

  test("moves along when the Trip moves, and goes with its Destination", async () => {
    const f = await routeFixture();
    const nara = (
      await f.call(OWNER, "POST", `${f.base}/destinations`, { name: "Nara", timeZone: "Asia/Tokyo" })
    ).body;
    for (const date of ["2027-04-08", "2027-04-09"]) {
      await f.call(OWNER, "POST", `${f.base}/days/${date}/day-trips`, { destinationId: nara.id });
    }
    await f.call(OWNER, "PATCH", f.base, { startDate: "2027-04-02", moveEverything: true });
    expect((await overview(f)).dayTrips.map((d: any) => d.date)).toEqual(["2027-04-09", "2027-04-10"]);
    expect((await f.call(OWNER, "DELETE", `${f.base}/destinations/${nara.id}`)).status).toBe(204);
    expect((await overview(f)).dayTrips).toEqual([]);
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
