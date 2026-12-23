import { describe, expect, test } from "bun:test";
import { OWNER, routeFixture } from "./route-fixture.ts";

async function withIdeas() {
  const f = await routeFixture();
  const idea = async (name: string, lat: number, lng: number, durationMin: number) =>
    (
      await f.call(OWNER, "POST", `${f.base}/ideas`, {
        name,
        lat,
        lng,
        durationMin,
        category: "temple",
      })
    ).body;
  return {
    ...f,
    palace: await idea("Gyeongbokgung", 37.5796, 126.977, 120),
    market: await idea("Gwangjang Market", 37.57, 126.9997, 60),
    tower: await idea("N Seoul Tower", 37.5512, 126.9882, 90),
  };
}

describe("Day Plans", () => {
  test("the overview counts each day's Visits", async () => {
    const f = await withIdeas();
    await f.call(OWNER, "POST", `${f.base}/days/2027-04-02/entries`, { kind: "visit", ideaId: f.palace.id });
    await f.call(OWNER, "POST", `${f.base}/days/2027-04-02/entries`, { kind: "note", note: "Laundry" });
    const { days } = (await f.call(OWNER, "GET", f.base)).body;
    const visits = Object.fromEntries(days.map((d: any) => [d.date, d.visits]));
    expect(visits["2027-04-02"]).toBe(1);
    expect(visits["2027-04-03"]).toBe(0);
  });

  test("times run from the Stay through each Visit, and an Anchor stays fixed", async () => {
    const f = await withIdeas();
    const date = "2027-04-02";
    const add = (ideaId: string, extra = {}) =>
      f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, { kind: "visit", ideaId, ...extra });
    await add(f.palace.id);
    await add(f.market.id, { anchorTime: "13:00" });
    await add(f.tower.id);

    const day = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
    expect(day).toMatchObject({ dayNumber: 2, isTravelDay: false, start: "09:00", stopIds: [f.seoul.id] });
    expect(day.items.map((i: any) => i.kind)).toEqual(["stay", "visit", "visit", "visit", "stay"]);
    const [stay, palace, market, tower] = day.items;
    expect(stay.arrive).toBe("09:00");
    expect(palace.hop.source).toBe("estimate");
    expect(palace.entry.idea.name).toBe("Gyeongbokgung");
    // The market is anchored at 13:00: we wait for it, then the tower follows from 14:00.
    expect(market.arrive).toBe("13:00");
    expect(market.anchor).toBe("13:00");
    expect(tower.arriveMinutes).toBe(14 * 60 + tower.hop.minutes);
    expect(day.warnings).toEqual([]);

    // A long morning makes the Anchor late; it keeps its time and warns.
    await f.call(OWNER, "PATCH", `${f.base}/entries/${palace.entry.id}`, { durationMin: 300 });
    const late = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
    expect(late.items[2].arrive).toBe("13:00");
    expect(late.warnings).toEqual([
      { kind: "lateForAnchor", key: market.entry.id, minutes: expect.any(Number) },
    ]);

    // An end time for the day warns when the plan runs past it.
    await f.call(OWNER, "PATCH", `${f.base}/days/${date}`, { endTime: "14:00" });
    const short = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
    expect(short.settings.endTime).toBe("14:00");
    expect(short.warnings.map((w: any) => w.kind)).toContain("pastDayEnd");
  });

  test("a Travel Day starts at check-out and runs through the Segments to check-in", async () => {
    const f = await withIdeas();
    const date = "2027-04-05";
    const visit = (
      await f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, { kind: "visit", ideaId: f.market.id })
    ).body;
    let day = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
    expect(day.isTravelDay).toBe(true);
    expect(day.start).toBe("11:00");
    // The market is in Seoul, so its Visit comes before the train; Busan has no Stay yet.
    expect(day.items.map((i: any) => i.kind)).toEqual(["checkOut", "visit", "segment"]);
    expect(day.items[1].arrive > "11:00").toBe(true);
    expect(day.warnings).toEqual([]);
    const segmentKey = day.items[2].key;
    expect(day.items[2]).toMatchObject({ arrive: "13:00", leave: "15:40" });

    // Put after the train by hand, it stays there.
    const order = (ids: string[]) => f.call(OWNER, "PUT", `${f.base}/days/${date}/order`, { ids });
    await order(["checkOut", segmentKey, visit.id]);
    day = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
    expect(day.items.map((i: any) => i.kind)).toEqual(["checkOut", "segment", "visit"]);
    day = (await order(["checkOut", visit.id, segmentKey])).body;
    expect(day.items.map((i: any) => i.kind)).toEqual(["checkOut", "visit", "segment"]);
  });

  test("the day after an overnight Segment is a Travel Day that starts at the landing", async () => {
    const f = await withIdeas();
    await f.call(OWNER, "POST", `${f.base}/legs/${f.ferryLeg.id}/options`, {
      title: "Night ferry",
      bookingStatus: "booked",
      select: true,
      segments: [
        {
          mode: "ferry",
          fromName: "Busan Port",
          fromLat: 35.1146,
          fromLng: 129.0453,
          toName: "Osaka Port",
          toLat: 34.6467,
          toLng: 135.4131,
          departDate: "2027-04-06",
          departTime: "19:30",
          departTz: "Asia/Seoul",
          arriveDate: "2027-04-07",
          arriveTime: "08:30",
          arriveTz: "Asia/Tokyo",
        },
      ],
    });
    const day = (await f.call(OWNER, "GET", `${f.base}/days/2027-04-07`)).body;
    expect(day.isTravelDay).toBe(true);
    expect(day.start).toBe("08:30");
    expect(day.items.map((i: any) => i.kind)).toEqual(["arrival", "checkIn"]);
    expect(day.items[0]).toMatchObject({ arrive: "08:30", anchor: "08:30" });
  });

  test("moving a Visit to another day appends it there and recomputes both days", async () => {
    const f = await withIdeas();
    const add = (date: string, ideaId: string) =>
      f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, { kind: "visit", ideaId });
    const palace = (await add("2027-04-02", f.palace.id)).body;
    await add("2027-04-02", f.tower.id);
    await add("2027-04-03", f.market.id);

    const moved = await f.call(OWNER, "POST", `${f.base}/entries/${palace.id}/move`, { date: "2027-04-03" });
    expect(moved.status).toBe(200);
    const from = (await f.call(OWNER, "GET", `${f.base}/days/2027-04-02`)).body;
    const to = (await f.call(OWNER, "GET", `${f.base}/days/2027-04-03`)).body;
    expect(from.items.filter((i: any) => i.kind === "visit").map((i: any) => i.entry.idea.name)).toEqual([
      "N Seoul Tower",
    ]);
    expect(from.items[1].entry.position).toBe(0);
    expect(to.items.filter((i: any) => i.kind === "visit").map((i: any) => i.entry.idea.name)).toEqual([
      "Gwangjang Market",
      "Gyeongbokgung",
    ]);
    // The tower now comes first on Apr 2, straight from the hotel.
    expect(from.items[1].arriveMinutes).toBe(9 * 60 + from.items[1].hop.minutes);

    // The Ideas say where each is scheduled, and in which place of that day.
    const board = (await f.call(OWNER, "GET", `${f.base}/ideas`)).body;
    const badges = Object.fromEntries(board.map((i: any) => [i.name, i.visits.map((v: any) => v.dayNumber)]));
    expect(badges).toEqual({ Gyeongbokgung: [3], "Gwangjang Market": [3], "N Seoul Tower": [2] });
    const places = Object.fromEntries(board.map((i: any) => [i.name, i.visits[0].position]));
    expect(places).toEqual({ "Gwangjang Market": 0, Gyeongbokgung: 1, "N Seoul Tower": 0 });
  });

  test("reordering a day, marking Visits done or skipped, and removing one keeps the Idea", async () => {
    const f = await withIdeas();
    const date = "2027-04-03";
    const add = (ideaId: string) =>
      f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, { kind: "visit", ideaId });
    const a = (await add(f.palace.id)).body;
    const b = (await add(f.market.id)).body;
    const day = (await f.call(OWNER, "PUT", `${f.base}/days/${date}/order`, { ids: [b.id, a.id] })).body;
    expect(day.items.map((i: any) => i.key)).toEqual(["stay:start", b.id, a.id, "stay:end"]);

    await f.call(OWNER, "PATCH", `${f.base}/entries/${b.id}`, { status: "skipped" });
    const skipped = (await f.call(OWNER, "GET", `${f.base}/days/${date}`)).body;
    expect(skipped.items[1].entry.status).toBe("skipped");
    // A skipped Visit takes no time: the palace is reached straight from the hotel.
    expect(skipped.items[2].arriveMinutes).toBe(9 * 60 + skipped.items[2].hop.minutes);

    expect((await f.call(OWNER, "DELETE", `${f.base}/entries/${a.id}`)).status).toBe(204);
    const board = (await f.call(OWNER, "GET", `${f.base}/ideas`)).body;
    expect(board.find((i: any) => i.id === f.palace.id).visits).toEqual([]);

    expect((await f.call(OWNER, "GET", `${f.base}/days/2027-05-01`)).status).toBe(404);
    expect((await f.call(OWNER, "PUT", `${f.base}/days/${date}/order`, { ids: [] })).status).toBe(400);
  });
});
