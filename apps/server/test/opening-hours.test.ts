import { describe, expect, spyOn, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { hoursProblem, hoursText, type PlaceHours } from "@travelog/domain/rules";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { placeHours } from "../src/integrations/opening-hours.ts";
import { IntegrationError } from "../src/integrations/types.ts";
import { cachedPlaces } from "../src/services/place-cache.ts";
import { lookUpPlaces, placesAhead } from "../src/services/place-hours.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

// A Trip in autumn 2027: Chuseok (14–16 September in Korea), Japan's Respect for the Aged Day (20th).
const TRIP = { startDate: "2027-09-06", endDate: "2027-09-26" };
const osm = (value: string, countryCode: string | null = "CN") =>
  placeHours(
    { weekdayDescriptions: value.split("; "), periods: [] },
    { countryCode, checked: "2027-09-01" },
    TRIP,
  )!;
const on = (hours: PlaceHours, day: number) => hoursText(hours, `2027-09-${String(day).padStart(2, "0")}`);

describe("hours as OpenStreetMap has them", () => {
  // All of these are the hours of real places in Xi'an, Tokyo, Seoul and Osaka, or written like them.
  test("weekdays, several spans, seasons, all day", () => {
    expect(osm("Tu-Su 09:30-17:00").text).toEqual(["Mon closed", "Tue–Sun 09:30–17:00"]);
    expect(osm("Mo-Fr 11:30-14:00,17:00-22:00; Sa,Su 11:30-22:00").text).toEqual([
      "Mon–Fri 11:30–14:00, 17:00–22:00",
      "Sat–Sun 11:30–22:00",
    ]);
    const palace = "Jan-Feb,Nov-Dec 09:00-17:00; Mar-May,Sep-Oct 09:00-18:00; Jun-Aug 09:00-18:30; Tu off";
    expect(osm(palace).text).toEqual(["Mon 09:00–18:00", "Tue closed", "Wed–Sun 09:00–18:00"]);
    expect(osm("24/7").text).toEqual(["Every day open 24 hours"]);
  });

  test("past midnight belongs to the day it opened", () => {
    const bar = osm("Tu-Th,Su 18:00-24:00; Fr,Sa 17:00-26:30");
    expect([on(bar, 10), on(bar, 11), on(bar, 12), on(bar, 13)]).toEqual([
      "17:00–02:30",
      "17:00–02:30",
      "18:00–24:00",
      "Closed",
    ]);
  });

  test("public holidays: as the hours say, and uncertain when they say nothing", () => {
    const says = osm("Mo-Fr 07:00-21:30; PH,Sa,Su 08:30-21:00", "KR");
    expect([on(says, 13), on(says, 14), on(says, 17)]).toEqual(["07:00–21:30", "08:30–21:00", "07:00–21:30"]);
    expect(says.text.at(-1)).toStartWith("Other hours on 14");
    expect(on(osm("Mo-Sa 10:00-20:00; PH off", "JP"), 20)).toBe("Closed");
    // A museum closed on Mondays is often open on one that is a holiday.
    expect(on(osm("Tu-Su 09:30-17:00", "JP"), 20)).toBe("Public holiday, usually closed");
    expect(on(osm("Tu-Su 09:30-17:00", null), 20)).toBe("Closed");
  });

  test("a public holiday in a short Trip isn't taken for the usual day", () => {
    const short = placeHours(
      { weekdayDescriptions: ["Mo-Su 10:00-20:00; PH off"], periods: [] },
      { countryCode: "JP", checked: "2027-09-01" },
      { startDate: "2027-09-18", endDate: "2027-09-26" },
    )!;
    expect(short.text).toEqual(["Every day 10:00–20:00", "Other hours on 20 September, 23 September"]);
    expect(short.days.map((d) => d.date)).toEqual(["2027-09-20", "2027-09-23"]);
    const visit = { anchorMinutes: null, durationMin: null };
    expect(hoursProblem(short, "2027-09-20", visit)).toBe("Closed on Mon 20 September");
  });

  test("holidays the hours don't mention keep the usual hours of the season", () => {
    // The only Thursday, 29 April, is a holiday; in May it is closed.
    const april = placeHours(
      { weekdayDescriptions: ["Apr 09:00-17:00"], periods: [] },
      { countryCode: "JP", checked: "2027-04-01" },
      { startDate: "2027-04-24", endDate: "2027-04-30" },
    )!;
    expect(april.text).toEqual(["Every day 09:00–17:00"]);
  });

  test("a holiday that begins the afternoon before doesn't last a day longer", () => {
    // Ramadan Bayram in Turkey: from the day before, 9 to 11 March 2027.
    const turkey = placeHours(
      { weekdayDescriptions: ["Mo-Su 10:00-20:00; PH off"], periods: [] },
      { countryCode: "TR", checked: "2027-03-01" },
      { startDate: "2027-03-01", endDate: "2027-03-21" },
    )!;
    expect(turkey.days.map((d) => d.date)).toEqual(["2027-03-09", "2027-03-10", "2027-03-11"]);
  });

  test("half a holiday for a part of the people closes nothing", () => {
    const china = placeHours(
      { weekdayDescriptions: ["Mo-Su 09:00-18:00; PH off"], periods: [] },
      { countryCode: "CN", checked: "2027-05-01" },
      { startDate: "2027-05-04", endDate: "2027-05-12" },
    )!;
    expect(china).toMatchObject({ text: ["Every day 09:00–18:00"], days: [] });
  });

  test("a day without certain times is unknown, the others aren't", () => {
    expect(osm("Tu-Su sunrise-sunset").text).toEqual(["Mon closed", "Tue–Sun unknown"]);
    expect(osm("Mo-Sa 18:30+; Su off").text).toEqual(["Mon–Sat unknown", "Sun closed"]);
  });

  test("what has more than one reading, or none, is shown as written", () => {
    for (const value of [
      "Mo-Su 10:00-7:00", // 19:00, most likely
      "17:00 ~ 02:00",
      "11:00-14:30; 17:30-22:00", // the second rule replaces the first, though nobody meant that
      "by appointment",
      '"by appointment"',
      "18:00+",
      "Mo-Fr 09:00-17:00; SH off",
      "24시간",
      // As a travel guide writes them.
      "09:30-17:00, closed on Mondays",
      "M-F 09:00-17:00",
      "Daily 10:00-22:00",
      "Mo off", // open on the other days, though it doesn't say so
      "closed",
    ])
      expect({ value, week: osm(value).week, text: osm(value).text }).toEqual({
        value,
        week: null,
        text: value.split("; "),
      });
  });

  test("out of season it is closed, and that is certain", () => {
    expect(osm("Dec-Mar 09:00-17:00").text).toEqual(["Every day closed"]);
  });
});

test("Google's hours: periods over midnight, all day, and public holidays it doesn't know of", () => {
  const at = (day: number, hour: number, minute = 0) => ({ day, hour, minute });
  const google = (periods: { open: ReturnType<typeof at>; close: ReturnType<typeof at> | null }[]) =>
    placeHours(
      { weekdayDescriptions: ["Monday: …"], periods },
      { countryCode: "JP", checked: "2027-09-01" },
      TRIP,
    )!;
  const bar = google([
    { open: at(6, 18), close: at(0, 2) },
    { open: at(1, 9, 30), close: at(1, 17) },
  ]);
  expect(bar.text).toEqual(["Mon 09:30–17:00", "Tue–Fri closed", "Sat 18:00–02:00", "Sun closed"]);
  expect(on(bar, 20)).toBe("Public holiday, usually 09:30–17:00");
  // One period for the working days, and one from Friday evening to Sunday.
  expect(google([{ open: at(1, 0), close: at(6, 0) }]).text).toEqual([
    "Mon–Fri open 24 hours",
    "Sat–Sun closed",
  ]);
  expect(google([{ open: at(5, 18), close: at(0, 12) }]).text).toEqual([
    "Mon–Thu closed",
    "Fri 18:00–24:00",
    "Sat open 24 hours",
    "Sun 00:00–12:00",
  ]);
  expect(google([{ open: at(0, 0), close: null }]).text).toEqual(["Every day open 24 hours"]);
});

const MUSEUM = {
  ref: "osm:museum",
  name: "Museum",
  location: { lat: 37.57, lng: 126.98 },
  openingHours: { weekdayDescriptions: ["Tu-Su,PH 09:00-18:00"], periods: [] },
};
const NO_HOURS = { ref: "osm:park", name: "Park", location: { lat: 37.56, lng: 126.98 } };

describe("on a Trip", () => {
  async function setup() {
    const places = fakePlaces([MUSEUM, NO_HOURS], {}, "osm");
    const f = await routeFixture({ places });
    const idea = async (name: string, placeRef: string | null) =>
      (await f.call(OWNER, "POST", `${f.base}/ideas`, { name, placeRef, lat: 37.57, lng: 126.98 })).body;
    return { ...f, places, idea };
  }

  test("listing Ideas asks no source; opening a day looks up its Visits for the next time", async () => {
    const f = await setup();
    const museum = await f.idea("Museum", MUSEUM.ref);
    await f.idea("Elsewhere", NO_HOURS.ref);
    expect(museum.hours).toBeNull();
    // 5 April 2027 is a Monday.
    const day = `${f.base}/days/2027-04-05`;
    const { body: visit } = await f.call(OWNER, "POST", `${day}/entries`, {
      kind: "visit",
      ideaId: museum.id,
    });
    const asked = () => f.places.calls.filter((c) => c.method === "details").map((c) => c.arg);
    const itemOf = (body: { items: { entry?: { id: string } }[] }) =>
      body.items.find((i) => i.entry?.id === visit.id) as any;

    expect(itemOf((await f.call(OWNER, "GET", day)).body).hoursProblem).toBeNull();
    await f.call(OWNER, "GET", `${f.base}/ideas`);
    expect(asked()).toEqual([]);
    await f.call(OWNER, "GET", `${day}?refresh=routes`);
    await lookUpPlaces(f.db, f.places, []);
    expect(asked()).toEqual([MUSEUM.ref]);

    const { body: after } = await f.call(OWNER, "GET", day);
    expect(itemOf(after).hoursProblem).toBe("Closed on Mondays");
    expect(itemOf(after).entry.idea.hours.text).toEqual(["Mon closed", "Tue–Sun 09:00–18:00"]);
    // Older Android apps would show the ones they don't know as something else.
    expect(after.warnings).toEqual([]);

    await f.call(OWNER, "PATCH", `${f.base}/entries/${visit.id}`, { status: "done" });
    expect(itemOf((await f.call(OWNER, "GET", day)).body).hoursProblem).toBeNull();
  });

  test("lookups in the background: each once, a few an hour, and none after a refusal", async () => {
    const f = await setup();
    const many = Array.from({ length: 30 }, (_, i) => ({ ...MUSEUM, ref: `osm:${i}` }));
    const places = fakePlaces(many, {}, "osm");
    const refs = many.map((p) => p.ref);
    await Promise.all([lookUpPlaces(f.db, places, refs), lookUpPlaces(f.db, places, refs)]);
    expect(places.calls).toHaveLength(20);
    expect(new Set(places.calls.map((c) => c.arg)).size).toBe(20);

    // Gone from its source: not asked for with every run, and it doesn't stop the others.
    const h = await setup();
    const gone = refs.slice(0, 3);
    await lookUpPlaces(h.db, fakePlaces([], {}, "osm"), gone);
    const later = fakePlaces(many, {}, "osm");
    await lookUpPlaces(h.db, later, [...gone, refs[3]!]);
    expect(later.calls.map((c) => c.arg)).toEqual([refs[3]!]);

    const g = await setup();
    let asked = 0;
    const refusing = {
      ...places,
      details: () => {
        asked++;
        return Promise.reject(new IntegrationError("Too many requests", 502, 429));
      },
    };
    await lookUpPlaces(g.db, refusing, refs);
    await lookUpPlaces(g.db, refusing, [...refs, "osm:other"]);
    expect(asked).toBe(1);
  });

  test("old copies are renewed one after another, and by the same rules", async () => {
    const f = await setup();
    const refs = Array.from({ length: 30 }, (_, i) => `osm:${i}`);
    const fill = () =>
      f.db
        .insert(schema.placeCache)
        .values(
          refs.map((ref) => ({
            ref,
            language: "en",
            data: { ...MUSEUM, ref } as never,
            full: true,
            fetchedAt: "2026-01-02T00:00:00Z",
          })),
        )
        .run();
    fill();
    const asked: string[] = [];
    let running = 0;
    let most = 0;
    let answer = async (_ref: string): Promise<never> => {
      throw new IntegrationError("Gone", 502, 404);
    };
    const places = cachedPlaces(f.db, {
      ...f.places,
      details: async (ref) => {
        asked.push(ref);
        most = Math.max(most, ++running);
        await Promise.resolve();
        return answer(ref).finally(() => running--);
      },
    });
    const start = Date.now();
    const clock = spyOn(Date, "now");
    try {
      const at = async (hours: number) => {
        clock.mockReturnValue(start + hours * 3_600_000);
        asked.length = 0;
        await lookUpPlaces(f.db, places, refs);
        return [...asked];
      };
      // Gone: the others get their turn, and none is asked for again within the week.
      expect(await at(0)).toEqual(refs.slice(0, 20));
      expect(most).toBe(1);
      expect(await at(59 / 60)).toEqual(refs.slice(20));
      expect(await at(2)).toEqual([]);
      // A week later the source refuses: one request, then a pause.
      answer = async () => {
        throw new IntegrationError("Too many requests", 502, 429);
      };
      expect(await at(200)).toEqual([refs[0]!]);
      expect(await at(200.5)).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });

  test("a place opened while it waits isn't asked for a second time", async () => {
    const f = await setup();
    const refs = ["osm:a", "osm:b", "osm:c"];
    const asked: string[] = [];
    const places = cachedPlaces(f.db, {
      ...f.places,
      details: async (ref) => {
        asked.push(ref);
        return { ...MUSEUM, ref } as never;
      },
    });
    const run = lookUpPlaces(f.db, places, refs);
    await places.details("osm:c");
    await run;
    expect(asked.toSorted()).toEqual(refs);
  });

  test("the upkeep takes planned Visits first, and no Trip that is over", async () => {
    const f = await setup();
    await f.idea("Park", NO_HOURS.ref);
    const museum = await f.idea("Museum", MUSEUM.ref);
    await f.call(OWNER, "POST", `${f.base}/days/2027-04-06/entries`, { kind: "visit", ideaId: museum.id });
    expect(placesAhead(f.db, "2027-04-01")).toEqual([MUSEUM.ref, NO_HOURS.ref]);
    expect(placesAhead(f.db, "2027-04-11")).toEqual([]);
  });

  test("an old copy is still shown, with its date, and looked up again", async () => {
    const f = await setup();
    const museum = await f.idea("Museum", MUSEUM.ref);
    await lookUpPlaces(f.db, cachedPlaces(f.db, f.places), [MUSEUM.ref]);
    f.db.update(schema.placeCache).set({ fetchedAt: "2026-01-02T00:00:00Z" }).run();
    const { body } = await f.call(OWNER, "GET", `${f.base}/ideas`);
    expect(body.find((i: { id: string }) => i.id === museum.id).hours).toMatchObject({
      checked: "2026-01-02",
    });
  });
});
