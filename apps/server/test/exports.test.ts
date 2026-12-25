import { expect, test } from "bun:test";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import ICAL from "ical.js";
import { vtimezone } from "../src/services/ics.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

// The ICS feed is checked with ical.js (Mozilla's parser) using only the VTIMEZONEs in the feed, so
// a wrong offset shows up as a wrong UTC time. KML is checked with fast-xml-parser.

function parseCalendar(text: string) {
  ICAL.TimezoneService.reset();
  const calendar = new ICAL.Component(ICAL.parse(text));
  for (const tz of calendar.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);
  const events = calendar.getAllSubcomponents("vevent").map((v) => new ICAL.Event(v));
  return { calendar, events };
}

async function icsUrl(f: Awaited<ReturnType<typeof routeFixture>>) {
  const { icsUrl } = (await f.call(OWNER, "GET", `${f.base}/sharing`)).body;
  return new URL(icsUrl).pathname;
}

test("the ICS feed holds the selected Segments and Stay check-ins/outs at the right local times", async () => {
  const f = await routeFixture();
  // A flight from Home in Vienna (summer time, UTC+2) to Seoul (UTC+9), arriving the next day.
  await f.call(OWNER, "POST", `${f.base}/legs/${f.homeLeg.id}/options`, {
    title: "OS 67",
    bookingStatus: "booked",
    segments: [
      {
        mode: "flight",
        carrier: "Austrian",
        number: "OS 67",
        fromName: "Vienna",
        fromCode: "VIE",
        toName: "Seoul Incheon",
        toCode: "ICN",
        departDate: "2027-03-31",
        departTime: "13:20",
        departTz: "Europe/Vienna",
        arriveDate: "2027-04-01",
        arriveTime: "06:15",
        arriveTz: "Asia/Seoul",
        seat: "31K",
        bookingRef: "ABC123",
      },
    ],
  });

  const path = await icsUrl(f);
  const res = await f.app.request(path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
  const text = await res.text();

  // Lines end in CRLF and are folded at 75 octets.
  expect(text.endsWith("\r\n")).toBe(true);
  expect(text.replaceAll("\r\n", "")).not.toContain("\n");
  for (const line of text.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);

  const { calendar, events } = parseCalendar(text);
  expect(calendar.getFirstPropertyValue("x-wr-calname")).toBe("Korea → Japan");
  expect(calendar.getAllSubcomponents("vtimezone").map((tz) => tz.getFirstPropertyValue("tzid"))).toEqual([
    "Asia/Seoul",
    "Europe/Vienna",
  ]);
  const byTitle = new Map(events.map((e) => [e.summary, e]));
  expect([...byTitle.keys()].sort()).toEqual([
    "Check in: Hotel Myeongdong",
    "Check in: Namba Inn",
    "Check out: Hotel Myeongdong",
    "Check out: Namba Inn",
    "Flight Austrian OS 67: Vienna → Seoul Incheon",
    "Train Korail KTX 101: Seoul Station → Busan Station",
  ]);

  const flight = byTitle.get("Flight Austrian OS 67: Vienna → Seoul Incheon")!;
  expect(flight.startDate.toJSDate().toISOString()).toBe("2027-03-31T11:20:00.000Z");
  expect(flight.endDate.toJSDate().toISOString()).toBe("2027-03-31T21:15:00.000Z");
  expect(flight.startDate.zone.tzid).toBe("Europe/Vienna");
  expect(flight.endDate.zone.tzid).toBe("Asia/Seoul");
  expect(flight.location).toBe("Vienna (VIE)");
  expect(flight.description).toContain("Seat: 31K");
  expect(flight.description).toContain("Booking reference: ABC123");

  const train = byTitle.get("Train Korail KTX 101: Seoul Station → Busan Station")!;
  expect(train.startDate.toJSDate().toISOString()).toBe("2027-04-05T04:00:00.000Z");
  expect(train.endDate.toJSDate().toISOString()).toBe("2027-04-05T06:40:00.000Z");

  // Timed check-in/out when the Stay has times, else a whole day.
  const checkIn = byTitle.get("Check in: Hotel Myeongdong")!;
  expect(checkIn.startDate.toString()).toBe("2027-04-01T15:00:00");
  expect(checkIn.startDate.zone.tzid).toBe("Asia/Seoul");
  const namba = byTitle.get("Check in: Namba Inn")!;
  expect(namba.startDate.isDate).toBe(true);
  expect(namba.startDate.toString()).toBe("2027-04-07");
  expect(namba.endDate.toString()).toBe("2027-04-08");

  // The planned (not selected) ferry option has no Segments; nothing else sneaks in.
  expect(events.every((e) => e.uid.endsWith("@localhost"))).toBe(true);

  // UIDs stay the same when things change, so calendars update events instead of duplicating them.
  const before = events.map((e) => e.uid).sort();
  await f.call(OWNER, "PATCH", `${f.base}/stays/${f.seoulHotel.id}`, { checkInTime: "16:00" });
  const after = parseCalendar(await (await f.app.request(path)).text()).events;
  expect(after.map((e) => e.uid).sort()).toEqual(before);
  expect(after.find((e) => e.summary === "Check in: Hotel Myeongdong")!.startDate.toString()).toBe(
    "2027-04-01T16:00:00",
  );
});

test("a Stay's notes stay out of the ICS feed", async () => {
  const f = await routeFixture();
  await f.call(OWNER, "PATCH", `${f.base}/stays/${f.seoulHotel.id}`, {
    bookingRef: "HOTEL-REF-1",
    notes: "Door code 4711",
  });
  const text = await (await f.app.request(await icsUrl(f))).text();
  expect(text).toContain("HOTEL-REF-1");
  expect(text).not.toContain("4711");
});

test("the ICS feed has the planned Visits in the zone of the day, across a flight home, until switched off", async () => {
  const f = await routeFixture();
  await f.call(OWNER, "POST", `${f.base}/legs/${f.backLeg.id}/options`, {
    title: "OS 56",
    bookingStatus: "booked",
    segments: [
      {
        mode: "flight",
        fromName: "Osaka Kansai",
        toName: "Vienna",
        departDate: "2027-04-10",
        departTime: "11:00",
        departTz: "Asia/Tokyo",
        arriveDate: "2027-04-10",
        arriveTime: "17:00",
        arriveTz: "Europe/Vienna",
      },
    ],
  });
  const visit = async (date: string, name: string, more: Record<string, unknown> = {}) => {
    const idea = (
      await f.call(OWNER, "POST", `${f.base}/ideas`, { name, durationMin: 60, notes: "Ask for Kim" })
    ).body;
    return (
      await f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, {
        kind: "visit",
        ideaId: idea.id,
        ...more,
      })
    ).body;
  };
  await visit("2027-04-02", "Night market", { anchorTime: "23:30" });
  await visit("2027-04-02", "Late tea");
  const skipped = await visit("2027-04-03", "Palace");
  await f.call(OWNER, "PATCH", `${f.base}/entries/${skipped.id}`, { status: "skipped" });
  const flight = (await f.call(OWNER, "GET", `${f.base}/days/2027-04-10`)).body.items.find(
    (i: any) => i.kind === "segment",
  );
  const breakfast = await visit("2027-04-10", "Breakfast", { anchorTime: "07:30" });
  const dinner = await visit("2027-04-10", "Dinner", { anchorTime: "19:00" });
  await f.call(OWNER, "PUT", `${f.base}/days/2027-04-10/order`, {
    ids: [breakfast.id, flight.key, dinner.id],
  });

  await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-02`, { title: "Markets, then tea" });

  const path = await icsUrl(f);
  const feed = async () => await (await f.app.request(path)).text();
  const text = await feed();
  expect(text).not.toContain("Ask for Kim");
  const visits = new Map(
    parseCalendar(text)
      .events.filter((e) => e.uid.startsWith("visit-"))
      .map((e) => [
        e.summary,
        [e.startDate, e.endDate].map((at) => at.toJSDate().toISOString().slice(5, 16)),
      ]),
  );
  expect(Object.fromEntries(visits)).toEqual({
    // 23:30 in Seoul, past midnight.
    "Night market": ["04-02T14:30", "04-02T15:30"],
    "Late tea": ["04-02T15:30", "04-02T16:30"],
    // Before the flight in Osaka, after it in Vienna.
    Breakfast: ["04-09T22:30", "04-09T23:30"],
    Dinner: ["04-10T17:00", "04-10T18:00"],
  });

  // A title is on the whole day, which stays free for appointments.
  const [title] = parseCalendar(text).events.filter((e) => e.uid.startsWith("day-"));
  expect([title!.summary, title!.startDate.toString(), title!.endDate.toString()]).toEqual([
    "Markets, then tea",
    "2027-04-02",
    "2027-04-03",
  ]);
  expect(title!.component.getFirstPropertyValue("transp")).toBe("TRANSPARENT");

  expect((await f.call(OWNER, "GET", `${f.base}/sharing`)).body.icsVisits).toBe(true);
  const off = await f.call(OWNER, "PATCH", `${f.base}/sharing/ics`, { visits: false });
  expect(off.body.icsVisits).toBe(false);
  const without = await feed();
  expect(without).not.toMatch(/UID:(visit|day)-/);
  expect(without).toContain("Check in: Namba Inn");
});

test("rotating the ICS token retires the old URL", async () => {
  const f = await routeFixture();
  const old = await icsUrl(f);
  const rotated = (await f.call(OWNER, "POST", `${f.base}/sharing/ics/rotate`)).body;
  expect((await f.app.request(old)).status).toBe(404);
  expect((await f.app.request(new URL(rotated.icsUrl).pathname)).status).toBe(200);
  expect((await f.app.request("/ics/not-a-token.ics")).status).toBe(404);
});

test("VTIMEZONE carries the real offsets on both sides of a DST change", () => {
  ICAL.TimezoneService.reset();
  const lines = vtimezone("Europe/Vienna", 2027, 2027);
  const component = new ICAL.Component(
    ICAL.parse(["BEGIN:VCALENDAR", ...lines, "END:VCALENDAR"].join("\r\n")),
  );
  const zone = new ICAL.Timezone(component.getFirstSubcomponent("vtimezone")!);
  const at = (month: number, day: number, hour: number) =>
    ICAL.Time.fromData({ year: 2027, month, day, hour, minute: 0 }, zone).toJSDate().toISOString();
  expect(at(1, 15, 12)).toBe("2027-01-15T11:00:00.000Z");
  expect(at(3, 28, 1)).toBe("2027-03-28T00:00:00.000Z");
  expect(at(3, 28, 3)).toBe("2027-03-28T01:00:00.000Z");
  expect(at(7, 15, 12)).toBe("2027-07-15T10:00:00.000Z");
  expect(at(11, 15, 12)).toBe("2027-11-15T11:00:00.000Z");
  // A zone without DST is a single observance.
  expect(vtimezone("Asia/Seoul", 2027, 2027).filter((l) => l.startsWith("BEGIN:"))).toEqual([
    "BEGIN:VTIMEZONE",
    "BEGIN:STANDARD",
  ]);
});

async function withIdeas() {
  const f = await routeFixture();
  const idea = async (body: Record<string, unknown>) =>
    (await f.call(OWNER, "POST", `${f.base}/ideas`, body)).body;
  const palace = await idea({
    name: "Gyeongbokgung",
    localName: "경복궁",
    category: "temple",
    lat: 37.5796,
    lng: 126.977,
    placeRef: "google:ChIJod7tSseifDUR9hXHLFNGMIs",
    notes: "Go early & see the guard change",
  });
  const market = await idea({
    name: "Gwangjang Market",
    category: "food",
    lat: 37.57,
    lng: 126.9996,
  });
  await idea({ name: "Try sannakji", category: "food" });
  const castle = await idea({
    name: "Osaka Castle",
    localName: "大阪城",
    lat: 34.6873,
    lng: 135.5262,
  });
  const visit = (date: string, ideaId: string) =>
    f.call(OWNER, "POST", `${f.base}/days/${date}/entries`, { kind: "visit", ideaId });
  await f.call(OWNER, "PATCH", f.base, { localNames: ["ko", "ja"] });
  await visit("2027-04-02", market.id);
  await visit("2027-04-02", palace.id);
  await visit("2027-04-08", castle.id);
  return f;
}

async function kml(f: Awaited<ReturnType<typeof routeFixture>>, by: string) {
  const res = await f.app.request(`/api${f.base}/export.kml?by=${by}`, f.as(OWNER));
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/vnd.google-earth.kml+xml");
  const text = await res.text();
  expect(XMLValidator.validate(text)).toBe(true);
  const doc = new XMLParser({ isArray: (name) => ["Folder", "Placemark"].includes(name) }).parse(text).kml
    .Document;
  return { text, doc };
}

test("KML by Destination: one folder per Stop with the Ideas around it, then the ways between, then the rest", async () => {
  const f = await withIdeas();
  const more = { "Nara Park": [34.685, 135.843], Itsukushima: [34.296, 132.32], Hallasan: [33.362, 126.529] };
  for (const [name, [lat, lng]] of Object.entries(more))
    await f.call(OWNER, "POST", `${f.base}/ideas`, { name, lat, lng });
  const { text, doc } = await kml(f, "destination");
  expect(text).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
  expect(doc.name).toBe("Korea → Japan");
  expect(doc.Folder.map((folder: any) => folder.name)).toEqual([
    "Seoul",
    "Osaka",
    "On the way Busan → Osaka",
    "Elsewhere",
  ]);
  const seoul = doc.Folder[0].Placemark;
  expect(seoul.map((p: any) => p.name)).toEqual(["Gwangjang Market", "Gyeongbokgung (경복궁)"]);
  expect(seoul[1].Point.coordinates).toBe("126.977,37.5796,0");
  expect(seoul[1].description).toContain("Go early &amp; see the guard change");
  expect(seoul[1].description).toContain("query_place_id=ChIJod7tSseifDUR9hXHLFNGMIs");
  expect(seoul[0].description).toContain("query=37.57%2C126.9996");
  expect(doc.Folder[1].Placemark.map((p: any) => p.name)).toEqual(["Nara Park", "Osaka Castle (大阪城)"]);
});

test("KML by Day: one folder per Day with its Visits in Day Plan order", async () => {
  const f = await withIdeas();
  await f.call(OWNER, "PATCH", `${f.base}/days/2027-04-02`, { title: "Markets & palaces" });
  const { doc } = await kml(f, "day");
  expect(doc.Folder.map((folder: any) => folder.name)).toEqual([
    "Day 2 · 2027-04-02 · Seoul · Markets & palaces",
    "Day 8 · 2027-04-08 · Osaka",
  ]);
  expect(doc.Folder[0].Placemark.map((p: any) => p.name)).toEqual([
    "1. Gwangjang Market",
    "2. Gyeongbokgung (경복궁)",
  ]);
});

test("KML export is for members only", async () => {
  const f = await withIdeas();
  expect((await f.app.request(`/api${f.base}/export.kml`, f.as("stranger"))).status).toBe(404);
  expect((await f.app.request(`/api${f.base}/export.kml`)).status).toBe(401);
});

test("KML in mainland China: the link is shifted to Google's map, the placemark stays GPS", async () => {
  const f = await withIdeas();
  await f.call(OWNER, "POST", `${f.base}/ideas`, { name: "Bell Tower", lat: 34.2610119, lng: 108.9423419 });
  const { doc } = await kml(f, "destination");
  const tower = doc.Folder.flatMap((folder: any) => folder.Placemark).find(
    (p: any) => p.name === "Bell Tower",
  );
  expect(tower.Point.coordinates).toBe("108.9423419,34.2610119,0");
  expect(decodeURIComponent(tower.description)).toContain("query=34.259425,108.946998");
});
