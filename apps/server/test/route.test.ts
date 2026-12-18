import { describe, expect, test } from "bun:test";
import { fakeRates } from "../src/integrations/fakes.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const keys = (todos: { key: string }[]) => todos.map((t) => t.key).sort();

type Fixture = Awaited<ReturnType<typeof routeFixture>>;

/** Schedules a new Idea of the Destination on a date. */
async function schedule(f: Fixture, destinationId: string, name: string, date: string) {
  const idea = (await f.call(OWNER, "POST", `${f.base}/destinations/${destinationId}/ideas`, { name })).body;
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
        { key: `no-leg:home:${f.seoul.id}` },
        { key: `no-leg:${f.osaka.id}:home` },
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
    await f.call(OWNER, "POST", `${f.base}/legs`, { fromStopId: null, toStopId: f.seoul.id });
    await f.call(OWNER, "POST", `${f.base}/legs`, { fromStopId: f.osaka.id, toStopId: null });
    todos = (await f.call(OWNER, "GET", f.base)).body.todos;
    expect(
      todos.map((t: any) => t.key).filter((k: string) => k.includes("stay") || k.startsWith("no-leg")),
    ).toEqual([]);
    // The new Legs have no Leg Option yet: that is the next thing to do.
    expect(todos.filter((t: any) => t.key.startsWith("leg-unselected")).length).toBe(2);
  });

  test("reordering Stops keeps their nights and lays the route out again", async () => {
    const f = await routeFixture();
    const { status, body } = await f.call(OWNER, "PUT", `${f.base}/stops/order`, {
      ids: [f.busan.id, f.seoul.id, f.osaka.id],
    });
    expect(status).toBe(200);
    expect(body.map((s: any) => [s.id, s.position, s.arriveDate, s.departDate])).toEqual([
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

  test("resizing with shift moves later Stops, and booked things that no longer fit become Conflicts", async () => {
    const f = await routeFixture();
    const { status, body } = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 5,
      mode: "shift",
    });
    expect(status).toBe(200);
    expect(body.endDate).toBe("2027-04-11");
    expect(body.stops.map((s: any) => s.arriveDate)).toEqual(["2027-04-01", "2027-04-06", "2027-04-08"]);
    const overview = (await f.call(OWNER, "GET", f.base)).body;
    expect(overview.trip.endDate).toBe("2027-04-11");
    const conflicts = overview.todos.filter((t: any) => t.kind === "conflict").map((t: any) => t.key);
    // The booked KTX still leaves on Apr 5, and the booked Osaka hotel still starts on Apr 7.
    expect(conflicts.sort()).toEqual([`leg-date:${f.ktxLeg.id}`, `stay-dates:${f.osakaHotel.id}`].sort());
  });

  test("resizing with shorten lets the next Stop absorb the change", async () => {
    const f = await routeFixture();
    const { body } = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, {
      nights: 3,
      mode: "shorten",
    });
    expect(body.endDate).toBe("2027-04-10");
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
    expect(overview.legs).toEqual([]);
    // A Destination with a Stop can't go; a Day Trip Destination can.
    const nara = (
      await f.call(OWNER, "POST", `${f.base}/destinations`, {
        name: "Nara",
        timeZone: "Asia/Tokyo",
        baseDestinationId: f.osakaD.id,
      })
    ).body;
    expect((await f.call(OWNER, "GET", `${f.base}/destinations/${f.osakaD.id}`)).body.dayTrips).toEqual([
      { id: nara.id, name: "Nara" },
    ]);
    expect((await f.call(OWNER, "DELETE", `${f.base}/destinations/${f.osakaD.id}`)).status).toBe(409);
    expect((await f.call(OWNER, "DELETE", `${f.base}/destinations/${nara.id}`)).status).toBe(204);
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

    expect((await f.call(OWNER, "DELETE", `${f.base}/stops/${f.busan.id}`)).status).toBe(204);
    const history = (await f.call(OWNER, "GET", `${f.base}/changes`)).body;
    const deleted = history.filter((c: any) => c.action === "delete");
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
    await schedule(f, f.seoulD.id, "Gyeongbokgung", "2027-04-03");
    await schedule(f, f.osakaD.id, "Osaka Castle", "2027-04-08");
    await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-08`, { notes: "Castle at opening time" });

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

  test("shortening a Stop never deletes a Visit: one left outside its Stop is a Conflict", async () => {
    const f = await routeFixture();
    const visit = await schedule(f, f.seoulD.id, "Gyeongbokgung", "2027-04-04");
    await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/resize`, { nights: 2, mode: "shift" });
    // Seoul is now Apr 1–3 and Busan Apr 3–5: the Visit is still there, on a Busan day.
    expect((await day(f, "2027-04-04")).visits).toEqual(["Gyeongbokgung"]);
    const todos = (await f.call(OWNER, "GET", f.base)).body.todos;
    expect(todos.find((t: any) => t.key === `entry-date:${visit.id}`)).toEqual({
      key: `entry-date:${visit.id}`,
      kind: "conflict",
      title: "Gyeongbokgung is planned on 2027-04-04, but the route isn't in Seoul that day",
      link: { type: "entry", id: visit.id },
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
        error:
          "A Stop must be within the Trip's dates (2027-04-01 to 2027-04-10); change the Trip's dates first",
      },
    });
    const longer = { departDate: "2027-04-12" };
    expect((await f.call(OWNER, "PATCH", `${f.base}/stops/${f.osaka.id}`, longer)).status).toBe(400);

    expect(await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-08" })).toEqual({
      status: 400,
      body: {
        error:
          "The Stops run from 2027-04-01 to 2027-04-10, so the Trip must start by 2027-04-01 and end on 2027-04-10 or later. Move or shorten the Stops first.",
      },
    });
    expect((await f.call(OWNER, "PATCH", f.base, { endDate: "2027-04-12" })).status).toBe(200);
    expect((await f.call(OWNER, "PATCH", `${f.base}/stops/${f.osaka.id}`, longer)).status).toBe(200);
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
    expect(overview.totals.eur).toBe(0);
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
});
