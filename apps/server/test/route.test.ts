import { describe, expect, test } from "bun:test";
import { fakeRates } from "../src/integrations/fakes.ts";
import { makeApp } from "./helpers.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const keys = (todos: { key: string }[]) => todos.map((t) => t.key).sort();

type Fixture = Awaited<ReturnType<typeof routeFixture>>;

/** Schedules a new Idea in the middle of a city on a date. */
async function schedule(f: Fixture, { lat, lng }: { lat: number; lng: number }, name: string, date: string) {
  const idea = (await f.call(OWNER, "POST", `${f.base}/ideas`, { name, lat, lng })).body;
  return (await f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, { kind: "visit", ideaId: idea.id }))
    .body;
}

/** The names of a date's Visits and its day notes. */
async function day(f: Fixture, date: string) {
  const { items, settings } = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
  return {
    visits: items.filter((i: any) => i.kind === "visit").map((i: any) => i.entry.idea.name),
    notes: settings.notes,
  };
}

describe("route", () => {
  test("a Trip built step by step shows up in its overview", async () => {
    const f = await routeFixture();
    const { status, body } = await f.call(OWNER, "GET", f.base);
    expect(status).toBe(200);
    expect(body.role).toBe("owner");
    expect(body.stops.map((s: any) => [s.number, s.nights, s.stays.length])).toEqual([
      [1, 4, 1],
      [2, 2, 0],
      [3, 3, 1],
    ]);
    // Stays carry their position, so every map can draw them.
    expect(body.stops[0].stays[0]).toMatchObject({ name: "Hotel Myeongdong", lat: 37.5609, lng: 126.9862 });
    const ktx = body.legs.find((l: any) => l.id === f.ktxLeg.id);
    expect(ktx).toMatchObject({ optionCount: 1, selected: { title: "KTX 09:00", bookingStatus: "booked" } });
    expect(ktx.selected.segments[0]).toMatchObject({ number: "KTX 101", departTime: "13:00" });
    expect(body.days).toHaveLength(10);
    expect(body.days[4]).toMatchObject({
      date: "2027-04-05",
      isTravelDay: true,
      stopIds: [f.seoul.id, f.busan.id],
    });
    // The overview is a summary: no Ideas, Day Plans or notes of Destinations.
    expect(body.destinations[0].notes).toBeUndefined();
    expect(keys(body.todos)).toEqual(
      keys([
        { key: `stop-no-stay:${f.busan.id}` },
        { key: `leg-unselected:${f.homeLeg.id}` },
        { key: `leg-unselected:${f.backLeg.id}` },
        { key: `leg-unbooked:${f.ferryLeg.id}` },
      ]),
    );
  });

  test("generated To-dos clear themselves once the gap is fixed", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "POST", `${f.base}/stops/${f.busan.id}/stays`, {
      name: "Haeundae Guesthouse",
      checkInDate: "2027-04-05",
      checkOutDate: "2027-04-06",
    });
    let todos = (await f.call(OWNER, "GET", f.base)).body.todos;
    // One night is still without a bed.
    expect(todos.find((t: any) => t.key === `stay-gap:${f.busan.id}`).title).toContain("1 night");

    const stayId = (await f.call(OWNER, "GET", f.base)).body.stops[1].stays[0].id;
    await f.call(OWNER, "PATCH", `${f.base}/stays/${stayId}`, { checkOutDate: "2027-04-07" });
    await f.call(OWNER, "POST", `${f.base}/legs/${f.homeLeg.id}/options`, { title: "Fly VIE → ICN" });
    todos = (await f.call(OWNER, "GET", f.base)).body.todos;
    expect(todos.map((t: any) => t.key).filter((k: string) => k.includes("stay"))).toEqual([]);
    // The Leg home still has no Leg Option; the one from Home has one now, to book.
    expect(
      keys(todos.filter((t: any) => t.key.includes(f.homeLeg.id) || t.key.includes(f.backLeg.id))),
    ).toEqual(keys([{ key: `leg-unbooked:${f.homeLeg.id}` }, { key: `leg-unselected:${f.backLeg.id}` }]));
  });

  test("reordering Stops keeps their nights and lays the route out again", async () => {
    const f = await routeFixture();
    const { status, body } = await f.call(OWNER, "PUT", `${f.base}/stops/order`, {
      ids: [f.busan.id, f.seoul.id, f.osaka.id],
    });
    expect(status).toBe(200);
    expect(body.stops.map((s: any) => [s.id, s.position, s.arriveDate, s.departDate])).toEqual([
      [f.busan.id, 0, "2027-04-01", "2027-04-03"],
      [f.seoul.id, 1, "2027-04-03", "2027-04-07"],
      [f.osaka.id, 2, "2027-04-07", "2027-04-10"],
    ]);
    const todos = (await f.call(OWNER, "GET", f.base)).body.todos;
    // The booked Seoul hotel didn't move with its Stop.
    expect(todos.find((t: any) => t.key === `stay-dates:${f.seoulHotel.id}`)?.kind).toBe("conflict");

    const bad = await f.call(OWNER, "PUT", `${f.base}/stops/order`, { ids: [f.busan.id, f.seoul.id] });
    expect(bad.status).toBe(400);
  });

  test("resizing with shift moves later Stops into the free nights; the Trip end stays and booked things become Conflicts", async () => {
    const f = await routeFixture();
    // Two free nights before home.
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-12" });
    const { status, body } = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 5,
      mode: "shift",
    });
    expect(status).toBe(200);
    expect(body.stops.map((s: any) => s.arriveDate)).toEqual(["2027-04-01", "2027-04-06", "2027-04-08"]);
    const overview = (await f.call(OWNER, "GET", f.base)).body;
    expect(overview.trip).toMatchObject({ startDate: "2027-04-01", endDate: "2027-04-12" });
    const conflicts = overview.todos.filter((t: any) => t.kind === "conflict").map((t: any) => t.key);
    // The booked KTX still leaves on Apr 5, and the booked Osaka hotel still starts on Apr 7.
    expect(conflicts.sort()).toEqual([`leg-date:${f.ktxLeg.id}`, `stay-dates:${f.osakaHotel.id}`].sort());
  });

  test("a shift that would push a Stop past the Trip end is refused, and nothing moves", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-12" });
    const refused = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 7,
      mode: "shift",
    });
    expect(refused).toEqual({
      status: 400,
      body: {
        error:
          "Osaka would end on 13 Apr, after the Trip ends on 12 Apr: shorten a later Stop or move the Trip end",
      },
    });
    const overview = (await f.call(OWNER, "GET", f.base)).body;
    expect(overview.trip.endDate).toBe("2027-04-12");
    expect(overview.stops.map((s: any) => s.nights)).toEqual([4, 2, 3]);
  });

  test("resizing with shorten lets the next Stop absorb the change", async () => {
    const f = await routeFixture();
    const { body } = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 3,
      mode: "shorten",
    });
    expect(body.stops.map((s: any) => [s.arriveDate, s.departDate])).toEqual([
      ["2027-04-01", "2027-04-04"],
      ["2027-04-04", "2027-04-07"],
      ["2027-04-07", "2027-04-10"],
    ]);
    const conflicts = (await f.call(OWNER, "GET", f.base)).body.todos.filter(
      (t: any) => t.kind === "conflict",
    );
    expect(conflicts.map((t: any) => t.key).sort()).toEqual(
      [`leg-date:${f.ktxLeg.id}`, `stay-dates:${f.seoulHotel.id}`].sort(),
    );
    const tooMuch = await f.call(OWNER, "POST", `${f.base}/stops/${f.busan.id}/resize`, {
      nights: 6,
      mode: "shorten",
    });
    expect(tooMuch).toEqual({ status: 400, body: { error: "The next Stop would have no nights left" } });
  });

  test("selecting another Leg Option, and deleting a Stop removes its Legs once nothing is booked", async () => {
    const f = await routeFixture();
    const bus = (
      await f.call(OWNER, "POST", `${f.base}/legs/${f.ktxLeg.id}/options`, { title: "Express bus" })
    ).body;
    let leg = (await f.call(OWNER, "GET", `${f.base}/legs/${f.ktxLeg.id}`)).body;
    expect(leg.options.map((o: any) => [o.title, o.selected])).toEqual([
      ["KTX 09:00", true],
      ["Express bus", false],
    ]);
    await f.call(OWNER, "POST", `${f.base}/leg-options/${bus.id}/select`);
    leg = (await f.call(OWNER, "GET", `${f.base}/legs/${f.ktxLeg.id}`)).body;
    expect(leg.selectedOptionId).toBe(bus.id);

    // The KTX is still booked, though no longer selected: deleting Busan would lose that booking.
    expect(await f.call(OWNER, "DELETE", `${f.base}/stops/${f.busan.id}`)).toEqual({
      status: 409,
      body: {
        error: "Busan has bookings: the Leg Seoul → Busan. Cancel them or move them to another Stop first.",
      },
    });
    await f.call(OWNER, "PATCH", `${f.base}/leg-options/${f.ktx.id}`, { bookingStatus: "cancelled" });
    expect((await f.call(OWNER, "DELETE", `${f.base}/stops/${f.busan.id}`)).status).toBe(204);
    const overview = (await f.call(OWNER, "GET", f.base)).body;
    expect(overview.stops.map((s: any) => [s.number, s.id])).toEqual([
      [1, f.seoul.id],
      [2, f.osaka.id],
    ]);
    // Its Legs went with it, and its neighbours are connected by a new, empty Leg.
    expect(overview.legs.map((l: any) => [l.fromStopId, l.toStopId, l.optionCount])).toEqual(
      expect.arrayContaining([[f.seoul.id, f.osaka.id, 0]]),
    );
    expect(overview.legs.some((l: any) => l.id === f.ktxLeg.id || l.id === f.ferryLeg.id)).toBe(false);
    // A Destination with a Stop can't go; one without can.
    const nara = (
      await f.call(OWNER, "POST", `${f.base}/destinations`, {
        name: "Nara",
        timeZone: "Asia/Tokyo",
      })
    ).body;
    expect((await f.call(OWNER, "DELETE", `${f.base}/destinations/${f.osakaD.id}`)).status).toBe(409);
    expect((await f.call(OWNER, "DELETE", `${f.base}/destinations/${nara.id}`)).status).toBe(204);
  });
  test("deleting a Stop keeps its Ideas on the Trip", async () => {
    const f = await routeFixture();
    const spot = { lat: 35.1587, lng: 129.1604 };
    const { id } = (await f.call(OWNER, "POST", `${f.base}/ideas`, { name: "Haeundae Beach", ...spot })).body;
    await f.call(OWNER, "PATCH", `${f.base}/leg-options/${f.ktx.id}`, { bookingStatus: "cancelled" });
    expect((await f.call(OWNER, "DELETE", `${f.base}/stops/${f.busan.id}`)).status).toBe(204);
    expect((await f.call(OWNER, "GET", `${f.base}/ideas`)).body).toMatchObject([{ id, ...spot }]);
  });

  test("a Leg's notes come with the overview, for its Travel Day", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", `${f.base}/legs/${f.ferryLeg.id}`, { notes: "Tickets at the pier" });
    const { legs } = (await f.call(OWNER, "GET", f.base)).body;
    expect(legs.find((l: any) => l.id === f.ferryLeg.id).notes).toBe("Tickets at the pier");
  });

  test("deleting a Stop records every Stay, Leg, Leg Option and Segment it takes along", async () => {
    const f = await routeFixture();
    const stay = (
      await f.call(OWNER, "POST", `${f.base}/stops/${f.busan.id}/stays`, {
        name: "Haeundae Guesthouse",
        checkInDate: "2027-04-05",
        checkOutDate: "2027-04-07",
        bookingStatus: "cancelled",
        bookingRef: "HAE-42",
      })
    ).body;
    const segment = (await f.call(OWNER, "GET", `${f.base}/legs/${f.ktxLeg.id}`)).body.options[0].segments[0];
    // Bookings block the delete, so they are cancelled first; their details are still on the rows.
    await f.call(OWNER, "PATCH", `${f.base}/leg-options/${f.ktx.id}`, { bookingStatus: "cancelled" });

    const earlier = new Set((await f.call(OWNER, "GET", `${f.base}/changes`)).body.map((c: any) => c.id));
    expect((await f.call(OWNER, "DELETE", `${f.base}/stops/${f.busan.id}`)).status).toBe(204);
    const history = (await f.call(OWNER, "GET", `${f.base}/changes`)).body;
    const deleted = history.filter((c: any) => c.action === "delete" && !earlier.has(c.id));
    // The KTX Leg arrives with its cancelled option and Segment; the ferry Leg leaves with its option.
    expect(deleted.map((c: any) => c.entity).sort()).toEqual([
      "leg",
      "leg",
      "legOption",
      "legOption",
      "segment",
      "stay",
      "stop",
    ]);
    expect(deleted.map((c: any) => c.entityId)).toEqual(
      expect.arrayContaining([f.busan.id, stay.id, f.ktxLeg.id, f.ktx.id, segment.id, f.ferryLeg.id]),
    );
    // What was booked can be found again in the history.
    expect(deleted.find((c: any) => c.entity === "stay").fields.bookingRef).toEqual(["HAE-42", null]);
    expect(deleted.find((c: any) => c.entity === "segment").fields.number).toEqual(["KTX 101", null]);
  });

  test("a Stop's detail has its Stays in full, and only inside its own Trip", async () => {
    const f = await routeFixture();
    const { status, body } = await f.call(OWNER, "GET", `${f.base}/stops/${f.seoul.id}`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: f.seoul.id, arriveDate: "2027-04-01", departDate: "2027-04-05" });
    expect(body.stays).toEqual([
      expect.objectContaining({ name: "Hotel Myeongdong", checkInTime: "15:00", bookingStatus: "booked" }),
    ]);
    const other = (
      await f.call(OWNER, "POST", "/trips", { name: "Other", startDate: "2027-05-01", endDate: "2027-05-02" })
    ).body;
    expect((await f.call(OWNER, "GET", `/trips/${other.id}/stops/${f.seoul.id}`)).status).toBe(404);
  });

  test("a Stop's Visits and day settings move with it when a resize moves the Stop", async () => {
    const f = await routeFixture();
    await schedule(f, f.seoulD, "Gyeongbokgung", "2027-04-03");
    await schedule(f, f.osakaD, "Osaka Castle", "2027-04-08");
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-08`, { notes: "Castle at opening time" });
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-12" });

    await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, { nights: 6, mode: "shift" });
    // Osaka is now Apr 9–12: its day moves along by two days; Seoul's own day stays.
    expect(await day(f, "2027-04-10")).toEqual({ visits: ["Osaka Castle"], notes: "Castle at opening time" });
    expect(await day(f, "2027-04-08")).toEqual({ visits: [], notes: "" });
    expect((await day(f, "2027-04-03")).visits).toEqual(["Gyeongbokgung"]);
  });

  test("reordering moves each Stop's days, also onto dates another Stop leaves", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-03`, { notes: "Seoul: palace day" });
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-05`, { notes: "Busan: arrive by KTX" });
    const reorder = await f.call(OWNER, "PUT", `${f.base}/stops/order`, {
      ids: [f.busan.id, f.seoul.id, f.osaka.id],
    });
    expect(reorder.status).toBe(200);
    // Busan is now Apr 1–3 and Seoul Apr 3–7.
    expect((await day(f, "2027-04-01")).notes).toBe("Busan: arrive by KTX");
    expect((await day(f, "2027-04-05")).notes).toBe("Seoul: palace day");
  });

  test("a Day's title goes where its Day Plan goes; two that land on one day are both kept, until undone", async () => {
    const f = await routeFixture();
    const name = (date: string, title: string) => f.call(OWNER, "PATCH", `${f.base}/days/${date}`, { title });
    await name("2027-04-04", "Last of Seoul");
    await name("2027-04-05", " By KTX to the sea ");
    const titles = async () =>
      (await f.call(OWNER, "GET", f.base)).body.days.flatMap((d: any) =>
        d.title ? [[d.date, d.title]] : [],
      );
    const before = [
      ["2027-04-04", "Last of Seoul"],
      ["2027-04-05", "By KTX to the sea"],
    ];
    expect(await titles()).toEqual(before);
    const { body } = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 3,
      mode: "shift",
    });
    expect(await titles()).toEqual([["2027-04-04", "Last of Seoul / By KTX to the sea"]]);
    await f.call(OWNER, "POST", `${f.base}/undo`, { changes: body.undo });
    expect(await titles()).toEqual(before);
  });

  test("the first title of a day can be taken back from the history, a newer start time stays", async () => {
    const f = await routeFixture();
    const path = `${f.base}/days/2027-04-03`;
    await f.call(OWNER, "PATCH", path, { title: "Palaces" });
    const [first] = (await f.call(OWNER, "GET", `${f.base}/changes`)).body;
    expect(first).toMatchObject({ entity: "dayPlan", fields: { title: [null, "Palaces"] } });
    await f.call(OWNER, "PATCH", path, { startTime: "08:00" });
    expect((await f.call(OWNER, "POST", `${f.base}/undo`, { changes: [first.id] })).status).toBe(204);
    const settings = async () => (await f.call(OWNER, "GET", path)).body.settings;
    expect(await settings()).toEqual({ title: null, startTime: "08:00", endTime: null, notes: "" });

    // Emptied is the same as taken off.
    await f.call(OWNER, "PATCH", path, { title: "Palaces again" });
    await f.call(OWNER, "PATCH", path, { title: " " });
    expect((await settings()).title).toBeNull();
  });

  test("undoing a resize or a new order puts every day, free night and Leg back", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-14" });
    // Two free nights between Busan and Osaka.
    const dates = { stops: [{ id: f.osaka.id, arriveDate: "2027-04-09", departDate: "2027-04-12" }] };
    expect((await f.call(OWNER, "PUT", `${f.base}/stops/dates`, dates)).status).toBe(200);
    const days = ["2027-04-04", "2027-04-05", "2027-04-07", "2027-04-08", "2027-04-09", "2027-04-12"];
    for (const date of days) {
      await schedule(f, f.seoulD, `Visit ${date}`, date);
      await f.call(OWNER, "PATCH", `${f.base}/days/${date}`, { notes: `Note ${date}` });
    }
    const now = async () => {
      const { stops, legs } = (await f.call(OWNER, "GET", f.base)).body;
      return {
        stops: stops.map((s: any) => [s.id, s.arriveDate, s.departDate]),
        legs: legs.map((l: any) => [l.fromStopId, l.toStopId]).sort(),
        days: await Promise.all(days.map((date) => day(f, date))),
      };
    };
    const before = await now();
    const changes = [
      ["POST", `stops/${f.seoul.id}/resize`, { nights: 3, mode: "shift" }],
      ["POST", `stops/${f.seoul.id}/resize`, { nights: 3, mode: "shorten" }],
      ["POST", `stops/${f.seoul.id}/resize`, { nights: 5, mode: "shorten" }],
      ["PUT", "stops/order", { ids: [f.osaka.id, f.seoul.id, f.busan.id] }],
    ] as const;
    for (const [method, path, json] of changes) {
      const { status, body } = await f.call(OWNER, method, `${f.base}/${path}`, json);
      expect(status).toBe(200);
      expect(await now()).not.toEqual(before);
      expect((await f.call(OWNER, "POST", `${f.base}/undo`, { changes: body.undo })).status).toBe(204);
      expect(await now()).toEqual(before);
    }
  });

  test("a change of the route that something newer builds on can't be undone, and nothing moves", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-14" });
    const [seoul, busan, osaka] = [f.seoul.id, f.busan.id, f.osaka.id];
    const order = (...ids: string[]) => f.call(OWNER, "PUT", `${f.base}/stops/order`, { ids });
    const nights = (id: string, nights: number) =>
      f.call(OWNER, "POST", `${f.base}/stops/${id}/resize`, { nights, mode: "shift" });
    const undo = async (change: any) =>
      (await f.call(OWNER, "POST", `${f.base}/undo`, { changes: change.body.undo })).status;
    const route = async () => {
      const { stops, legs } = (await f.call(OWNER, "GET", f.base)).body;
      return {
        stops: stops.map((s: any) => [s.id, s.arriveDate, s.departDate]),
        legs: legs.map((l: any) => `${l.fromStopId}→${l.toStopId}`).sort(),
      };
    };
    const refused = async (change: any) => {
      const now = await route();
      expect(await undo(change)).toBe(409);
      expect(await route()).toEqual(now);
    };

    const start = await route();
    const [first, second] = [await order(busan, seoul, osaka), await order(busan, osaka, seoul)];
    await refused(first);
    // Newest first works.
    expect([await undo(second), await undo(first)]).toEqual([204, 204]);
    expect(await route()).toEqual(start);

    const longer = await nights(seoul, 6);
    await nights(busan, 4);
    await refused(longer);
    await nights(busan, 2);
    await nights(seoul, 4);

    // A Stop in the nights that became free, and a Trip that ends earlier.
    const shorter = await nights(osaka, 1);
    const [arriveDate, departDate] = ["2027-04-08", "2027-04-09"];
    const extra = { destinationId: f.seoulD.id, arriveDate, departDate, position: 3 };
    const added = await f.call(OWNER, "POST", `${f.base}/stops`, extra);
    await refused(shorter);
    await f.call(OWNER, "DELETE", `${f.base}/stops/${added.body.id}`);
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-09" });
    await refused(shorter);
  });

  test("undoing a new order after it was put back by hand doubles no Leg", async () => {
    const f = await routeFixture();
    const pairs = async () =>
      (await f.call(OWNER, "GET", f.base)).body.legs.map((l: any) => `${l.fromStopId}→${l.toStopId}`);
    const order = (...ids: string[]) => f.call(OWNER, "PUT", `${f.base}/stops/order`, { ids });
    const first = await order(f.osaka.id, f.busan.id, f.seoul.id);
    await order(f.seoul.id, f.busan.id, f.osaka.id);
    await f.call(OWNER, "POST", `${f.base}/undo`, { changes: first.body.undo });
    const legs = await pairs();
    expect(new Set(legs).size).toBe(legs.length);
  });

  test("undo says so when a day it would move back has a newer note", async () => {
    const f = await routeFixture();
    await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-12" });
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-08`, { notes: "Castle" });
    const change = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 5,
      mode: "shift",
    });
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-08`, { notes: "Newer" });
    const undone = await f.call(OWNER, "POST", `${f.base}/undo`, { changes: change.body.undo });
    expect(undone.status).toBe(409);
    expect((await day(f, "2027-04-09")).notes).toBe("Castle");
    expect((await day(f, "2027-04-08")).notes).toBe("Newer");
  });

  test("shortening a Stop never deletes a Visit: one left outside its Stop is a Conflict", async () => {
    const f = await routeFixture();
    const visit = await schedule(f, f.seoulD, "Gyeongbokgung", "2027-04-04");
    await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, { nights: 2, mode: "shift" });
    // Seoul is now Apr 1–3 and Busan Apr 3–5: the Visit is still there, on a Busan day.
    expect((await day(f, "2027-04-04")).visits).toEqual(["Gyeongbokgung"]);
    const { trip, todos } = (await f.call(OWNER, "GET", f.base)).body;
    // The Trip end stays: the two freed nights are nights without a Stop.
    expect(trip.endDate).toBe("2027-04-10");
    expect(todos.find((t: any) => t.key === "night-gap:2027-04-08")?.title).toBe(
      "No Stop for 2 nights between Osaka and Vienna (8–9 April)",
    );
    expect(todos.find((t: any) => t.key.startsWith("entry-date:"))).toMatchObject({
      key: `entry-date:2027-04-04:${f.seoulD.id}`,
      kind: "conflict",
      title: "Gyeongbokgung (Seoul) is on Sun 4 April, but you're in Busan, 325 km away",
      link: { type: "day", id: "2027-04-04" },
      conflict: { entries: [{ id: visit.id }] },
    });
  });

  test("Stops stay within the Trip's dates", async () => {
    const f = await routeFixture();
    const outside = await f.call(OWNER, "POST", `${f.base}/stops`, {
      destinationId: f.osakaD.id,
      arriveDate: "2027-04-12",
      departDate: "2027-04-20",
    });
    expect(outside).toEqual({
      status: 400,
      body: {
        error: "A Stop must be within the Trip's dates (1 Apr to 10 Apr); change the Trip's dates first",
      },
    });
    const longer = { departDate: "2027-04-12" };
    expect((await f.call(OWNER, "PATCH", `${f.base}/stops/${f.osaka.id}`, longer)).status).toBe(400);

    expect(await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-08" })).toEqual({
      status: 400,
      body: {
        error:
          "The Stops run from 1 Apr to 10 Apr, so the Trip must start by 1 Apr and end on 10 Apr or later. Move or shorten the Stops first.",
      },
    });
    // Adding or changing a Stop never moves the Trip's dates.
    expect((await f.call(OWNER, "GET", f.base)).body.trip).toMatchObject({
      startDate: "2027-04-01",
      endDate: "2027-04-10",
    });
    expect((await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-12" })).status).toBe(200);
    expect((await f.call(OWNER, "PATCH", `${f.base}/stops/${f.osaka.id}`, longer)).status).toBe(200);
  });

  test("moving the Trip's start with everything moves Stops, Stays, Segments and Visits; booked ones stay as Conflicts", async () => {
    const f = await routeFixture();
    await schedule(f, f.busanD, "Haeundae", "2027-04-06");
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-06`, { notes: "Beach day" });
    const bus = (
      await f.call(OWNER, "POST", `${f.base}/legs/${f.ferryLeg.id}/options`, {
        title: "Bus",
        select: true,
        segments: [
          {
            mode: "bus",
            fromName: "Busan",
            toName: "Osaka",
            departDate: "2027-04-07",
            departTime: "08:00",
            departTz: "Asia/Seoul",
            arriveDate: "2027-04-07",
            arriveTime: "20:00",
            arriveTz: "Asia/Tokyo",
          },
        ],
      })
    ).body;
    const busanHotel = (
      await f.call(OWNER, "POST", `${f.base}/stops/${f.busan.id}/stays`, {
        name: "Haeundae Guesthouse",
        checkInDate: "2027-04-05",
        checkOutDate: "2027-04-07",
        bookingStatus: "planned",
      })
    ).body;

    const moved = await f.call(OWNER, "PATCH", f.base, { startDate: "2027-04-08", moveEverything: true });
    expect(moved.status).toBe(200);
    // A week later, the same length.
    expect(moved.body).toMatchObject({ startDate: "2027-04-08", endDate: "2027-04-17" });

    const overview = (await f.call(OWNER, "GET", f.base)).body;
    expect(overview.stops.map((s: any) => [s.arriveDate, s.departDate])).toEqual([
      ["2027-04-08", "2027-04-12"],
      ["2027-04-12", "2027-04-14"],
      ["2027-04-14", "2027-04-17"],
    ]);
    const stayDates = (stopIndex: number, name: string) => {
      const s = overview.stops[stopIndex].stays.find((st: any) => st.name === name);
      return [s.checkInDate, s.checkOutDate];
    };
    // The planned Stay moves; the booked hotels keep their dates.
    expect(stayDates(1, busanHotel.name)).toEqual(["2027-04-12", "2027-04-14"]);
    expect(stayDates(0, "Hotel Myeongdong")).toEqual(["2027-04-01", "2027-04-05"]);
    const leg = (id: string) => overview.legs.find((l: any) => l.id === id);
    expect(leg(f.ferryLeg.id).selected).toMatchObject({ id: bus.id });
    expect(leg(f.ferryLeg.id).selected.segments[0].departDate).toBe("2027-04-14");
    expect(leg(f.ktxLeg.id).selected.segments[0].departDate).toBe("2027-04-05");
    // The Visit and the day's notes moved with Busan.
    expect(await day(f, "2027-04-13")).toEqual({ visits: ["Haeundae"], notes: "Beach day" });
    const keys = overview.todos.filter((t: any) => t.kind === "conflict").map((t: any) => t.key);
    expect(keys.sort()).toEqual(
      [`leg-date:${f.ktxLeg.id}`, `stay-dates:${f.seoulHotel.id}`, `stay-dates:${f.osakaHotel.id}`].sort(),
    );
    expect(keys.filter((k: string) => k.startsWith("entry-date:"))).toEqual([]);
  });

  test("moving the start with a new end keeps that end, and refuses one the moved Stops don't fit", async () => {
    const f = await routeFixture();
    expect(
      await f.call(OWNER, "PATCH", f.base, {
        startDate: "2027-04-03",
        endDate: "2027-04-10",
        moveEverything: true,
      }),
    ).toEqual({
      status: 400,
      body: {
        error:
          "Osaka would end on 12 Apr, after the Trip ends on 10 Apr: pick a later end or shorten the Stops first",
      },
    });
    const later = await f.call(OWNER, "PATCH", f.base, {
      startDate: "2027-04-03",
      endDate: "2027-04-15",
      moveEverything: true,
    });
    expect(later.body).toMatchObject({ startDate: "2027-04-03", endDate: "2027-04-15" });
    const { stops } = (await f.call(OWNER, "GET", f.base)).body;
    expect(stops[0].arriveDate).toBe("2027-04-03");
    // Without it, a new start leaves the Stops where they are, and must not leave one out.
    expect((await f.call(OWNER, "PATCH", f.base, { startDate: "2027-04-04" })).status).toBe(400);
  });

  test("Legs left off the route by a reorder are flagged, and their Segments stop counting", async () => {
    const f = await routeFixture({ rates: fakeRates({ KRW: 1500 }) });
    await f.call(OWNER, "PATCH", `${f.base}/leg-options/${f.ktx.id}`, { price: 59_800, currency: "KRW" });
    await f.call(OWNER, "PUT", `${f.base}/stops/order`, { ids: [f.seoul.id, f.osaka.id, f.busan.id] });

    const overview = (await f.call(OWNER, "GET", f.base)).body;
    const offRoute = overview.todos.filter((t: any) => t.key.startsWith("leg-off-route:"));
    expect(offRoute.map((t: any) => [t.link.id, t.kind])).toEqual([
      [f.ktxLeg.id, "conflict"],
      [f.ferryLeg.id, "gap"],
    ]);
    // The booked KTX on Apr 5 makes no Travel Day, no calendar event and no part of the total.
    expect(overview.days[4].isTravelDay).toBe(false);
    expect(overview.totals.amount).toBe(0);
    const { icsUrl } = (await f.call(OWNER, "GET", `${f.base}/sharing`)).body;
    expect(await (await f.app.request(new URL(icsUrl).pathname)).text()).not.toContain("KTX 101");
  });

  test("a Segment's arrival is checked against its departure as instants, across time zones", async () => {
    const f = await routeFixture();
    const segment = (depart: [string, string, string], arrive: [string, string, string]) => ({
      mode: "flight",
      fromName: "From",
      toName: "To",
      departDate: depart[0],
      departTime: depart[1],
      departTz: depart[2],
      arriveDate: arrive[0],
      arriveTime: arrive[1],
      arriveTz: arrive[2],
    });
    const option = (s: ReturnType<typeof segment>) =>
      f.call(OWNER, "POST", `${f.base}/legs/${f.ferryLeg.id}/options`, { title: "Test", segments: [s] });
    // Haneda after midnight lands in Honolulu the evening before, local time.
    const dateline = segment(
      ["2027-04-10", "00:30", "Asia/Tokyo"],
      ["2027-04-09", "12:40", "Pacific/Honolulu"],
    );
    expect((await option(dateline)).status).toBe(201);
    const backwards = segment(["2027-04-07", "18:00", "Asia/Seoul"], ["2027-04-07", "09:00", "Asia/Seoul"]);
    expect(await option(backwards)).toEqual({
      status: 400,
      body: { error: "A Segment can't arrive before it departs" },
    });
  });

  test("a Leg Option tagged with a mode needs no Segments or title, and its new Segments take the mode", async () => {
    const f = await routeFixture();
    const created = await f.call(OWNER, "POST", `${f.base}/legs/${f.backLeg.id}/options`, { mode: "train" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: "Train", mode: "train" });
    const overview = (await f.call(OWNER, "GET", f.base)).body;
    expect(overview.legs.find((l: any) => l.id === f.backLeg.id)).toMatchObject({
      modes: ["train"],
      modesTentative: false,
      selected: { title: "Train", mode: "train", segments: [] },
    });

    const ride = {
      fromName: "Osaka",
      toName: "Tokyo",
      departDate: "2027-04-10",
      departTime: "09:00",
      departTz: "Asia/Tokyo",
      arriveDate: "2027-04-10",
      arriveTime: "11:30",
      arriveTz: "Asia/Tokyo",
    };
    const segment = await f.call(OWNER, "POST", `${f.base}/leg-options/${created.body.id}/segments`, ride);
    expect(segment).toMatchObject({ status: 201, body: { mode: "train" } });
    const nested = await f.call(OWNER, "POST", `${f.base}/legs/${f.backLeg.id}/options`, {
      mode: "bus",
      segments: [ride, { ...ride, mode: "ferry" }],
    });
    const detail = (await f.call(OWNER, "GET", `${f.base}/legs/${f.backLeg.id}`)).body;
    const bus = detail.options.find((o: any) => o.id === nested.body.id);
    expect(bus).toMatchObject({ title: "Bus", mode: "bus" });
    expect(bus.segments.map((s: any) => s.mode)).toEqual(["bus", "ferry"]);

    // The tag can be cleared; then nothing tells a new Segment or title what to be.
    await f.call(OWNER, "PATCH", `${f.base}/leg-options/${created.body.id}`, { mode: null });
    expect(await f.call(OWNER, "POST", `${f.base}/leg-options/${created.body.id}/segments`, ride)).toEqual({
      status: 400,
      body: { error: "A Segment needs a mode (its Leg Option has none to take)" },
    });
    expect(await f.call(OWNER, "POST", `${f.base}/legs/${f.backLeg.id}/options`, {})).toEqual({
      status: 400,
      body: { error: "A Leg Option needs a title or a mode" },
    });
  });
});

describe("a Leg between every pair of neighbours", () => {
  /** A Trip Apr 1–13 with Destinations A–D (no Stops yet) and helpers to read its Legs by name. */
  async function emptyTrip() {
    const t = makeApp();
    const trip = (
      await t.call(OWNER, "POST", "/trips", {
        name: "Legs",
        startDate: "2027-04-01",
        endDate: "2027-04-13",
        homeName: "Vienna",
      })
    ).body;
    const base = `/trips/${trip.id}`;
    const names = new Map<string | null, string>([[null, "Home"]]);
    const dest: Record<string, string> = {};
    for (const name of ["A", "B", "C", "D"]) {
      dest[name] = (
        await t.call(OWNER, "POST", `${base}/destinations`, { name, timeZone: "Asia/Seoul" })
      ).body.id;
    }
    const stop = async (name: string, arriveDate: string, departDate: string, position?: number) => {
      const s = (
        await t.call(OWNER, "POST", `${base}/stops`, {
          destinationId: dest[name],
          arriveDate,
          departDate,
          position,
        })
      ).body;
      names.set(s.id, name);
      return s;
    };
    const overview = async () => (await t.call(OWNER, "GET", base)).body;
    /** "A→B" for each Leg, in the order of the route where possible. */
    const legs = async () =>
      ((await overview()).legs as any[])
        .map((l) => `${names.get(l.fromStopId)}→${names.get(l.toStopId)}`)
        .sort();
    const legBetween = async (from: { id: string } | null, to: { id: string } | null) =>
      ((await overview()).legs as any[]).find(
        (l) => l.fromStopId === (from?.id ?? null) && l.toStopId === (to?.id ?? null),
      );
    return { ...t, base, stop, overview, legs, legBetween };
  }

  test("adding Stops one by one leaves exactly the Legs Home→1, 1→2, 2→3 and 3→Home", async () => {
    const t = await emptyTrip();
    await t.stop("A", "2027-04-01", "2027-04-04");
    expect(await t.legs()).toEqual(["A→Home", "Home→A"]);
    await t.stop("B", "2027-04-04", "2027-04-07");
    expect(await t.legs()).toEqual(["A→B", "B→Home", "Home→A"]);
    await t.stop("C", "2027-04-07", "2027-04-10");
    expect(await t.legs()).toEqual(["A→B", "B→C", "C→Home", "Home→A"]);
    // Each is waiting for a Leg Option, and no pair asks for a Leg.
    const todos = (await t.overview()).todos.map((x: any) => x.key);
    expect(todos.filter((k: string) => k.startsWith("leg-unselected"))).toHaveLength(4);
    expect(todos.filter((k: string) => k.startsWith("no-leg") || k.startsWith("leg-off-route"))).toEqual([]);
  });

  test("inserting a Stop in the middle replaces the empty Leg it splits with two, and the history has all three", async () => {
    const t = await emptyTrip();
    const a = await t.stop("A", "2027-04-01", "2027-04-04");
    const c = await t.stop("C", "2027-04-07", "2027-04-10");
    const old = await t.legBetween(a, c);
    await t.stop("B", "2027-04-04", "2027-04-07", 1);
    expect(await t.legs()).toEqual(["A→B", "B→C", "C→Home", "Home→A"]);
    const history = (await t.call(OWNER, "GET", `${t.base}/changes`)).body;
    expect(
      history.some((x: any) => x.entity === "leg" && x.entityId === old.id && x.action === "delete"),
    ).toBe(true);
  });

  test("reordering keeps a Leg with a Leg Option off the route, and replaces the empty ones", async () => {
    const t = await emptyTrip();
    const a = await t.stop("A", "2027-04-01", "2027-04-04");
    const b = await t.stop("B", "2027-04-04", "2027-04-07");
    const c = await t.stop("C", "2027-04-07", "2027-04-10");
    const ab = await t.legBetween(a, b);
    await t.call(OWNER, "POST", `${t.base}/legs/${ab.id}/options`, { title: "KTX" });
    const bc = await t.legBetween(b, c);
    await t.call(OWNER, "PATCH", `${t.base}/legs/${bc.id}`, { notes: "Ask about the night bus" });

    expect((await t.call(OWNER, "PUT", `${t.base}/stops/order`, { ids: [b.id, a.id, c.id] })).status).toBe(
      200,
    );
    // A→B has a Leg Option and B→C a note: both stay, off the route. The empty ones went.
    expect(await t.legs()).toEqual(["A→B", "A→C", "B→A", "B→C", "C→Home", "Home→B"]);
    const todos = (await t.overview()).todos.map((x: any) => x.key);
    expect(todos).toEqual(expect.arrayContaining([`leg-off-route:${ab.id}`, `leg-off-route:${bc.id}`]));

    // Back in the old order, the kept Legs are on the route again and nothing is doubled.
    await t.call(OWNER, "PUT", `${t.base}/stops/order`, { ids: [a.id, b.id, c.id] });
    expect(await t.legs()).toEqual(["A→B", "B→C", "C→Home", "Home→A"]);
    expect((await t.legBetween(a, b)).id).toBe(ab.id);
  });

  test("deleting a middle Stop connects its neighbours with a new Leg", async () => {
    const t = await emptyTrip();
    const a = await t.stop("A", "2027-04-01", "2027-04-04");
    const b = await t.stop("B", "2027-04-04", "2027-04-07");
    await t.stop("C", "2027-04-07", "2027-04-10");
    const ab = await t.legBetween(a, b);
    await t.call(OWNER, "POST", `${t.base}/legs/${ab.id}/options`, { title: "Bus", bookingStatus: "booked" });
    // A booked Leg still blocks the delete.
    expect((await t.call(OWNER, "DELETE", `${t.base}/stops/${b.id}`)).status).toBe(409);
    await t.call(OWNER, "DELETE", `${t.base}/legs/${ab.id}`);
    expect((await t.call(OWNER, "DELETE", `${t.base}/stops/${b.id}`)).status).toBe(204);
    expect(await t.legs()).toEqual(["A→C", "C→Home", "Home→A"]);
  });

  test("a Leg deleted by hand stays deleted until the route changes; creating one takes the empty Leg's place", async () => {
    const t = await emptyTrip();
    const a = await t.stop("A", "2027-04-01", "2027-04-04");
    const b = await t.stop("B", "2027-04-04", "2027-04-07");
    const ab = await t.legBetween(a, b);
    await t.call(OWNER, "DELETE", `${t.base}/legs/${ab.id}`);
    expect(await t.legs()).toEqual(["B→Home", "Home→A"]);
    expect((await t.overview()).todos.map((x: any) => x.title)).toContain("Add a Leg from A to B");

    const made = await t.call(OWNER, "POST", `${t.base}/legs`, { fromStopId: a.id, toStopId: b.id });
    expect(made.status).toBe(201);
    // An agent that still creates the Leg first gets a fresh one in place of the empty one.
    const again = await t.call(OWNER, "POST", `${t.base}/legs`, { fromStopId: a.id, toStopId: b.id });
    expect(again.status).toBe(201);
    expect(await t.legs()).toEqual(["A→B", "B→Home", "Home→A"]);
    // One with a Leg Option is never replaced.
    await t.call(OWNER, "POST", `${t.base}/legs/${again.body.id}/options`, { title: "Train" });
    const refused = await t.call(OWNER, "POST", `${t.base}/legs`, { fromStopId: a.id, toStopId: b.id });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("add Leg Options to it");
  });
  test("a Leg Option's title follows its mode until someone names it", async () => {
    const f = await routeFixture();
    const url = (id: string) => `${f.base}/leg-options/${id}`;
    const train = (await f.call(OWNER, "POST", `${f.base}/legs/${f.backLeg.id}/options`, { mode: "train" }))
      .body;
    expect(await f.call(OWNER, "PATCH", url(train.id), { mode: "ferry" })).toMatchObject({
      status: 200,
      body: { title: "Ferry", titleCustom: false, mode: "ferry" },
    });

    // A title given by hand stays when the mode changes, until it is set back to null.
    await f.call(OWNER, "PATCH", url(train.id), { title: "Night ferry" });
    expect((await f.call(OWNER, "PATCH", url(train.id), { mode: "bus" })).body).toMatchObject({
      title: "Night ferry",
      titleCustom: true,
      mode: "bus",
    });
    expect((await f.call(OWNER, "PATCH", url(train.id), { title: null })).body).toMatchObject({
      title: "Bus",
      titleCustom: false,
    });
    const named = (
      await f.call(OWNER, "POST", `${f.base}/legs/${f.backLeg.id}/options`, {
        title: "JR Pass",
        mode: "train",
      })
    ).body;
    expect((await f.call(OWNER, "PATCH", url(named.id), { mode: "flight" })).body).toMatchObject({
      title: "JR Pass",
      titleCustom: true,
    });
  });

  test("a booking on a Leg Option makes its one Segment, by its mode, between the Leg's Stops", async () => {
    const f = await routeFixture();
    const option = (await f.call(OWNER, "POST", `${f.base}/legs/${f.ferryLeg.id}/options`, { mode: "ferry" }))
      .body;
    const booking = {
      departDate: "2027-04-07",
      departTime: "15:00",
      arriveDate: "2027-04-08",
      arriveTime: "10:00",
      bookingRef: "PANSTAR-77",
      seat: "B12",
      booked: true,
    };
    const put = await f.call(OWNER, "PUT", `${f.base}/leg-options/${option.id}/booking`, booking);
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ bookingStatus: "booked" });
    const detail = (await f.call(OWNER, "GET", `${f.base}/legs/${f.ferryLeg.id}`)).body;
    const saved = detail.options.find((o: any) => o.id === option.id);
    expect(saved).toMatchObject({ title: "Ferry", bookingStatus: "booked" });
    expect(saved.segments).toEqual([
      expect.objectContaining({
        mode: "ferry",
        fromName: "Busan",
        departTz: "Asia/Seoul",
        toName: "Osaka",
        arriveTz: "Asia/Tokyo",
        departTime: "15:00",
        arriveDate: "2027-04-08",
        bookingRef: "PANSTAR-77",
        seat: "B12",
      }),
    ]);

    // Saving again changes that Segment rather than adding one; unticking Booked goes back to planned.
    const again = await f.call(OWNER, "PUT", `${f.base}/leg-options/${option.id}/booking`, {
      ...booking,
      departTime: "16:00",
      seat: null,
      booked: false,
    });
    expect(again.body).toMatchObject({ bookingStatus: "planned" });
    expect(again.body.segments).toEqual([
      expect.objectContaining({ id: saved.segments[0].id, departTime: "16:00", seat: null }),
    ]);
  });
});

test("the list of Trips has the nights of their Stops with the beds for them, in route order", async () => {
  const f = await routeFixture();
  const [trip] = (await f.call(OWNER, "GET", "/trips")).body;
  expect(trip).toMatchObject({ id: f.base.split("/")[2], role: "owner" });
  expect(trip.stops.map((s: { id: string }) => s.id)).toEqual([f.seoul.id, f.busan.id, f.osaka.id]);
  const { stops } = (await f.call(OWNER, "GET", f.base)).body;
  for (const [i, stop] of stops.entries()) {
    expect(trip.stops[i]).toMatchObject({ arriveDate: stop.arriveDate, departDate: stop.departDate });
    expect(trip.stops[i].stays.map((s: { bookingStatus: string }) => s.bookingStatus)).toEqual(
      stop.stays.map((s: { bookingStatus: string }) => s.bookingStatus),
    );
  }
});
