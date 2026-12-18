import { describe, expect, test } from "bun:test";
import { timeZoneAt } from "../src/integrations/timezone.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

test("timeZoneAt looks up zones offline, and is null for nonsense", () => {
  expect(timeZoneAt(37.5665, 126.978)).toBe("Asia/Seoul");
  expect(timeZoneAt(34.6937, 135.5023)).toBe("Asia/Tokyo");
  expect(timeZoneAt(48.2082, 16.3738)).toBe("Europe/Vienna");
  expect(timeZoneAt(-33.8688, 151.2093)).toBe("Australia/Sydney");
  expect(timeZoneAt(91, 0)).toBeNull();
});

describe("zones from coordinates", () => {
  test("a Destination without a zone gets the one at its coordinates; an explicit zone wins", async () => {
    const f = await routeFixture();
    const create = (body: object) => f.call(OWNER, "POST", `${f.base}/destinations`, body);
    expect((await create({ name: "Taipei", lat: 25.033, lng: 121.5654 })).body.timeZone).toBe("Asia/Taipei");
    expect((await create({ name: "Odd", lat: 25.033, lng: 121.5654, timeZone: "UTC" })).body.timeZone).toBe(
      "UTC",
    );
    const none = await create({ name: "Nowhere" });
    expect(none.status).toBe(400);
    expect(none.body.error).toContain("time zone or coordinates");
  });

  test("Segment hubs get their zones from their coordinates", async () => {
    const f = await routeFixture();
    const option = (
      await f.call(OWNER, "POST", `${f.base}/legs/${f.ferryLeg.id}/options`, {
        title: "Flight",
        segments: [
          {
            mode: "flight",
            fromName: "Gimhae",
            fromLat: 35.1795,
            fromLng: 128.9382,
            toName: "Kansai",
            toLat: 34.4347,
            toLng: 135.244,
            departDate: "2027-04-07",
            departTime: "10:00",
            arriveDate: "2027-04-07",
            arriveTime: "11:30",
          },
        ],
      })
    ).body;
    const leg = (await f.call(OWNER, "GET", `${f.base}/legs/${f.ferryLeg.id}`)).body;
    const segment = leg.options.find((o: any) => o.id === option.id).segments[0];
    expect(segment).toMatchObject({ departTz: "Asia/Seoul", arriveTz: "Asia/Tokyo" });

    const missing = await f.call(OWNER, "POST", `/trips/${f.trip.id}/leg-options/${option.id}/segments`, {
      mode: "train",
      fromName: "A",
      toName: "B",
      departDate: "2027-04-07",
      departTime: "12:00",
      arriveDate: "2027-04-07",
      arriveTime: "13:00",
      arriveTz: "Asia/Tokyo",
    });
    expect(missing.status).toBe(400);
  });
});
