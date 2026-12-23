import { describe, expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";
import { OWNER } from "./route-fixture.ts";

// Going via a place between two Stops: Stopovers, their rides and the way back to going direct.
// The dates are far ahead, because a Leg of the past gets no To-dos for its rides.

const DAY = "2040-04-20";
const spots = {
  Onomichi: { lat: 34.409, lng: 133.205 },
  Kyoto: { lat: 35.0116, lng: 135.7681 },
  Hiroshima: { lat: 34.3955, lng: 132.4536 },
  Himeji: { lat: 34.8394, lng: 134.6939 },
};

/** Onomichi until 20 April, Kyoto from then on, a Stay in each. */
async function fixture() {
  const { call } = makeApp();
  const send = async (method: string, path: string, body?: unknown) =>
    call(OWNER, method, `${base}${path}`, body);
  const trip = await call(OWNER, "POST", "/trips", {
    name: "Seto",
    startDate: "2040-04-17",
    endDate: "2040-04-25",
  });
  const base = `/trips/${trip.body.id}`;
  const stop = async (name: "Onomichi" | "Kyoto", arriveDate: string, departDate: string) => {
    const place = { name, timeZone: "Asia/Tokyo", ...spots[name] };
    const { id: destinationId } = (await send("POST", "/destinations", place)).body;
    const { id } = (await send("POST", "/stops", { destinationId, arriveDate, departDate })).body;
    await send("POST", `/stops/${id}/stays`, {
      name: `${name} Inn`,
      ...spots[name],
      checkInDate: arriveDate,
      checkOutDate: departDate,
    });
    return id as string;
  };
  const from = await stop("Onomichi", "2040-04-17", DAY);
  const to = await stop("Kyoto", DAY, "2040-04-25");
  const overview = async () => (await send("GET", "")).body;
  const leg = async () =>
    (await overview()).legs.find((l: any) => l.fromStopId === from && l.toStopId === to);
  const { id: legId } = await leg();
  const plan = async (spot: keyof typeof spots, name = `${spot} sight`) => {
    const idea = (await send("POST", "/ideas", { name, ...spots[spot] })).body;
    return (await send("POST", `/days/${DAY}/entries`, { kind: "visit", ideaId: idea.id })).body;
  };
  return {
    send,
    legId,
    leg,
    plan,
    overview,
    via: (name: "Hiroshima" | "Himeji") => send("POST", `/legs/${legId}/stopovers`, { name, ...spots[name] }),
    option: async (body: object) => (await send("POST", `/legs/${legId}/options`, body)).body,
    /** What is chosen for each ride. */
    rides: async () => {
      const { stopovers, rides } = await leg();
      const { options } = (await send("GET", `/legs/${legId}`)).body;
      const name = (key: string | null, end: string) =>
        key === null ? end : stopovers.find((s: any) => s.key === key).name;
      return rides.map(
        (r: any) =>
          `${name(r.from, "Onomichi")} → ${name(r.to, "Kyoto")}: ${options.find((o: any) => o.id === r.optionId)?.title ?? "?"}`,
      );
    },
    stopovers: async () => (await leg()).stopovers.map((s: any) => `${s.name}: ${s.visits.length}`),
    todos: async () =>
      (await overview()).todos.filter((t: any) => t.link.id === legId).map((t: any) => t.title),
    day: async () =>
      (await send("GET", `/days/${DAY}`)).body.items.map((i: any) =>
        i.ride ? `→ ${i.ride.toName}` : i.entry ? i.entry.idea.name : i.kind,
      ),
  };
}

describe("Stopovers on a Leg", () => {
  test("going via a place before anything is planned there, then planning it, is one Stopover", async () => {
    const f = await fixture();
    expect((await f.via("Hiroshima")).status).toBe(201);
    // Asking again changes nothing.
    await f.via("Hiroshima");
    expect(await f.stopovers()).toEqual(["Hiroshima: 0"]);
    expect(await f.todos()).toEqual([
      "Choose how to travel Onomichi → Hiroshima",
      "Choose how to travel Hiroshima → Kyoto",
    ]);
    expect(await f.day()).toEqual(["checkOut", "→ Hiroshima", "→ Kyoto", "checkIn"]);

    await f.plan("Hiroshima");
    await f.plan("Kyoto");
    await f.plan("Onomichi");
    expect(await f.stopovers()).toEqual(["Hiroshima: 1"]);
    expect(await f.day()).toEqual([
      "checkOut",
      "Onomichi sight",
      "→ Hiroshima",
      "Hiroshima sight",
      "→ Kyoto",
      "checkIn",
      "Kyoto sight",
    ]);
  });

  test("a Leg from Home has no place to go via", async () => {
    const f = await fixture();
    const home = (await f.overview()).legs.find((l: any) => l.fromStopId === null);
    expect((await f.send("POST", `/legs/${home.id}/stopovers`, { name: "X", lat: 1, lng: 1 })).status).toBe(
      400,
    );
  });

  test("choosing for one ride keeps what was chosen for the rest, and booking it makes the ride's Segment", async () => {
    const f = await fixture();
    await f.option({ mode: "train" });
    await f.plan("Hiroshima", "Hiroshima");
    expect(await f.rides()).toEqual(["Onomichi → Hiroshima: Train", "Hiroshima → Kyoto: Train"]);
    expect(await f.todos()).toEqual(["Book the train Onomichi → Kyoto"]);

    const [{ key }] = (await f.leg()).stopovers;
    const bus = await f.option({ mode: "bus", price: 2000, ride: { from: key, to: null }, select: true });
    expect(await f.rides()).toEqual(["Onomichi → Hiroshima: Train", "Hiroshima → Kyoto: Bus"]);
    expect(await f.todos()).toEqual([
      "Book the train Onomichi → Hiroshima",
      "Book the bus Hiroshima → Kyoto",
    ]);

    const booked = await f.send("PUT", `/leg-options/${bus.id}/booking`, {
      departDate: DAY,
      departTime: "18:00",
      arriveDate: DAY,
      arriveTime: "22:30",
      booked: true,
    });
    expect(booked.body.segments[0]).toMatchObject({ fromName: "Hiroshima", toName: "Kyoto" });
    expect(await f.todos()).toEqual(["Book the train Onomichi → Hiroshima"]);
    expect(await f.day()).toEqual(["checkOut", "→ Hiroshima", "Hiroshima", "segment", "checkIn"]);

    // The place stays on the Leg without its Visit, because a ride leaves from there.
    const [{ entryId }] = (await f.leg()).stopovers[0].visits;
    await f.send("DELETE", `/entries/${entryId}`);
    expect(await f.stopovers()).toEqual(["Hiroshima: 0"]);
    // And it can't go while the bus from there is booked.
    const refused = await f.send("POST", `/legs/${f.legId}/direct`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error ?? refused.body.message).toContain("Bus is booked");
  });

  test("a booking for the whole Leg counts for both rides, until it is said to be for one", async () => {
    const f = await fixture();
    const train = await f.option({ mode: "train", bookingStatus: "booked", price: 9000, currency: "JPY" });
    await f.plan("Hiroshima", "Hiroshima");
    expect(await f.todos()).toEqual([]);
    const { rides, selected, stopovers } = await f.leg();
    expect(rides.map((r: any) => [r.bookingStatus, r.shared])).toEqual([
      ["booked", true],
      ["booked", true],
    ]);
    expect(selected).toMatchObject({ bookingStatus: "booked", price: 9000 });

    await f.send("PATCH", `/leg-options/${train.id}`, { ride: { from: stopovers[0].key, to: null } });
    expect(await f.rides()).toEqual(["Onomichi → Hiroshima: ?", "Hiroshima → Kyoto: Train"]);
    expect(await f.todos()).toEqual(["Choose how to travel Onomichi → Hiroshima"]);
    // Making it one for the whole Leg again lets the Stopover go.
    await f.send("PATCH", `/leg-options/${train.id}`, { ride: { from: null, to: null } });
    expect((await f.send("POST", `/legs/${f.legId}/direct`, {})).status).toBe(200);
    expect((await f.leg()).selected).toMatchObject({ title: "Train", bookingStatus: "booked" });
  });

  test("going direct takes the Visits off the day, keeps the Ideas and the first ride's choice, and Undo brings all back", async () => {
    const f = await fixture();
    await f.plan("Hiroshima", "Peace Park");
    await f.plan("Hiroshima", "Okonomiyaki");
    await f.plan("Kyoto");
    const [{ key }] = (await f.leg()).stopovers;
    await f.option({ mode: "train", ride: { from: null, to: key } });
    const { key: id } = (await f.leg()).stopovers[0];
    await f.option({ mode: "bus", price: 100, currency: "JPY", ride: { from: id, to: null } });
    const [leg, day] = [await f.leg(), await f.day()];

    const direct = await f.send("POST", `/legs/${f.legId}/direct`, {});
    expect(direct.body).toMatchObject({ stopovers: 1, visits: 2 });
    expect(await f.stopovers()).toEqual([]);
    expect(await f.rides()).toEqual(["Onomichi → Kyoto: Train"]);
    expect(await f.day()).toEqual(["checkOut", "checkIn", "Kyoto sight"]);
    const { options } = (await f.send("GET", `/legs/${f.legId}`)).body;
    expect(options.map((o: any) => [o.title, o.selected])).toEqual([
      ["Train", true],
      ["Bus", false],
    ]);
    const ideas = (await f.send("GET", "/ideas")).body;
    expect(ideas.map((i: any) => [i.name, i.visits.length]).sort()).toEqual([
      ["Kyoto sight", 1],
      ["Okonomiyaki", 0],
      ["Peace Park", 0],
    ]);

    expect((await f.send("POST", "/undo", { changes: direct.body.undo })).status).toBe(204);
    expect(await f.leg()).toEqual(leg);
    expect(await f.day()).toEqual(day);
  });

  test("two Stopovers: one goes, and the ways to travel around it become one", async () => {
    const f = await fixture();
    await f.via("Himeji");
    await f.via("Hiroshima");
    // Where the detour is smallest, whatever was set first.
    expect(await f.stopovers()).toEqual(["Hiroshima: 0", "Himeji: 0"]);
    const [hiroshima, himeji] = (await f.leg()).stopovers;
    await f.option({ mode: "train", ride: { from: null, to: hiroshima.key } });
    await f.option({ mode: "train", ride: { from: hiroshima.key, to: himeji.key } });
    await f.option({ mode: "bus", ride: { from: himeji.key, to: null } });
    expect(await f.rides()).toEqual([
      "Onomichi → Hiroshima: Train",
      "Hiroshima → Himeji: Train",
      "Himeji → Kyoto: Bus",
    ]);
    await f.send("POST", `/legs/${f.legId}/direct`, { stopover: hiroshima.key });
    expect(await f.rides()).toEqual(["Onomichi → Himeji: Train", "Himeji → Kyoto: Bus"]);
    // The second train said nothing the first one doesn't.
    expect((await f.leg()).optionCount).toBe(2);
    // One for the whole Leg replaces both.
    await f.option({ title: "Night bus", mode: "bus", select: true });
    expect(await f.rides()).toEqual(["Onomichi → Himeji: Night bus", "Himeji → Kyoto: Night bus"]);
  });

  test("a new order of the day by hand holds, and the Stopovers follow it", async () => {
    const f = await fixture();
    await f.via("Hiroshima");
    await f.via("Himeji");
    const a = await f.plan("Hiroshima");
    const b = await f.plan("Himeji");
    const keys = async () => (await f.send("GET", `/days/${DAY}`)).body.items.map((i: any) => i.key);
    expect(await f.day()).toEqual([
      "checkOut",
      "→ Hiroshima",
      "Hiroshima sight",
      "→ Himeji",
      "Himeji sight",
      "→ Kyoto",
      "checkIn",
    ]);
    const swapped = (await keys()).map((k: string) => (k === a.id ? b.id : k === b.id ? a.id : k));
    await f.send("PUT", `/days/${DAY}/order`, { ids: swapped });
    expect(await f.stopovers()).toEqual(["Himeji: 1", "Hiroshima: 1"]);
    expect((await f.day()).slice(1, 5)).toEqual([
      "→ Himeji",
      "Himeji sight",
      "→ Hiroshima",
      "Hiroshima sight",
    ]);

    const last = [...(await keys()).filter((k: string) => k !== b.id), b.id];
    await f.send("PUT", `/days/${DAY}/order`, { ids: last });
    expect((await f.day()).at(-1)).toBe("Himeji sight");
  });

  test("a Destination a Segment names as its Stopover shows on the Leg, and direct unlinks it", async () => {
    const f = await fixture();
    const place = { name: "Hiroshima", timeZone: "Asia/Tokyo", ...spots.Hiroshima };
    const { id } = (await f.send("POST", "/destinations", place)).body;
    const ride = (from: string, to: string, departTime: string, arriveTime: string, more = {}) => ({
      fromName: from,
      toName: to,
      departDate: DAY,
      departTime,
      departTz: "Asia/Tokyo",
      arriveDate: DAY,
      arriveTime,
      arriveTz: "Asia/Tokyo",
      ...more,
    });
    await f.option({
      mode: "train",
      bookingStatus: "booked",
      segments: [
        ride("Onomichi", "Hiroshima Station", "09:00", "10:20", { stopoverDestinationId: id }),
        ride("Hiroshima Station", "Kyoto", "18:00", "19:40"),
      ],
    });
    expect(await f.stopovers()).toEqual(["Hiroshima: 0"]);
    await f.plan("Hiroshima");
    expect(await f.stopovers()).toEqual(["Hiroshima: 1"]);
    expect(await f.todos()).toEqual([]);
    expect(await f.day()).toEqual(["checkOut", "segment", "Hiroshima sight", "segment", "checkIn"]);
    await f.send("POST", `/legs/${f.legId}/direct`, {});
    expect(await f.stopovers()).toEqual([]);
    expect((await f.leg()).selected.segments).toHaveLength(2);
  });
});
