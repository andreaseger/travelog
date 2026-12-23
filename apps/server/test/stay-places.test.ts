import { describe, expect, test } from "bun:test";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const GRACERY = {
  ref: "google:ChIJgracery00000000000001",
  name: "Hotel Gracery Seoul",
  location: { lat: 37.5636, lng: 126.9834 },
  types: ["hotel", "lodging", "point_of_interest"],
  primaryType: "hotel",
  address: "12 Namdaemun-ro, Jung District, Seoul",
};
const HOSTEL = {
  ref: "google:ChIJhostel000000000000002",
  name: "Hongdae Guesthouse",
  location: { lat: 37.5563, lng: 126.9236 },
  types: ["guest_house", "lodging"],
  primaryType: "guest_house",
};
const RESTAURANT = {
  ref: "google:ChIJgraceryrestaurant00003",
  name: "Gracery Grill",
  location: { lat: 37.5637, lng: 126.9835 },
  types: ["restaurant", "food"],
  primaryType: "restaurant",
};

async function setup() {
  const places = fakePlaces([GRACERY, HOSTEL, RESTAURANT]);
  const f = await routeFixture({ places });
  const search = (input: string, destinationId = f.seoulD.id) =>
    f.call(
      OWNER,
      "GET",
      `${f.base}/destinations/${destinationId}/stay-places?input=${encodeURIComponent(input)}&session=s-1`,
    );
  return { ...f, places, search };
}

const newStay = {
  name: "Gracery",
  checkInDate: "2027-04-01",
  checkOutDate: "2027-04-05",
  checkInTime: "14:00",
  checkOutTime: "10:00",
};

test("a Stay's notes are saved, move with the Trip, and come back with Undo", async () => {
  const f = await setup();
  const seoul = f.seoulHotel.stopId;
  const stays = async () => (await f.call(OWNER, "GET", `${f.base}/stops/${seoul}`)).body.stays;
  const notes = "## Way in\nThe key box is *beside* the lift";
  await f.call(OWNER, "PATCH", `${f.base}/stays/${f.seoulHotel.id}`, { notes, bookingStatus: "planned" });
  const [saved] = await stays();
  expect(saved.notes).toBe(notes);
  const history = (await f.call(OWNER, "GET", `${f.base}/changes`)).body;
  expect(JSON.stringify(history)).toContain("beside* the lift");

  // A new start for the Trip moves the Stay; its notes come along.
  await f.call(OWNER, "PATCH", f.base, { startDate: "2027-04-03", moveEverything: true });
  expect((await stays())[0]).toMatchObject({ checkInDate: "2027-04-03", notes });

  // Undo of a deleted Stay creates it again from what the page had.
  const { id, stopId: _s, createdAt: _c, updatedAt: _u, ...values } = (await stays())[0];
  await f.call(OWNER, "DELETE", `${f.base}/stays/${id}`);
  expect(await stays()).toEqual([]);
  expect((await f.call(OWNER, "POST", `${f.base}/stops/${seoul}/stays`, { ...values, id })).status).toBe(201);
  expect((await stays())[0]).toMatchObject({ id, notes });
});

describe("Stays from places", () => {
  test("the Stay search suggests only lodging, biased to the Destination", async () => {
    const f = await setup();
    const found = await f.search("gracery");
    expect(found.status).toBe(200);
    expect(found.body.suggestions.map((s: any) => s.ref)).toEqual([GRACERY.ref]);
    expect(f.places.autocompletes).toEqual([
      {
        input: "gracery",
        session: "s-1",
        near: { lat: 37.5665, lng: 126.978 },
        kind: "lodging",
      },
    ]);

    // Under three characters is not worth a request against the daily quota.
    expect((await f.search("gr")).status).toBe(400);
    expect(f.places.autocompletes).toHaveLength(1);
  });

  test("without a place provider the search says so, and Stays are still typed by hand", async () => {
    const f = await routeFixture();
    const res = await f.call(
      OWNER,
      "GET",
      `${f.base}/destinations/${f.seoulD.id}/stay-places?input=hotel&session=s-1`,
    );
    expect(res.status).toBe(503);
    const typed = await f.call(OWNER, "POST", `${f.base}/stops/${f.busan.id}/stays`, {
      ...newStay,
      name: "Somewhere by the beach",
      checkInDate: "2027-04-05",
      checkOutDate: "2027-04-07",
    });
    expect(typed.status).toBe(201);
    expect(typed.body).toMatchObject({ placeRef: null, lat: null, lng: null });
  });

  test("a Stay made from a pick keeps the user's name, the place ref and fresh coordinates only", async () => {
    const f = await setup();
    const before = Date.now();
    const created = await f.call(OWNER, "POST", `${f.base}/stops/${f.seoul.id}/stays`, {
      ...newStay,
      placeRef: GRACERY.ref,
      session: "s-1",
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: "Gracery",
      placeRef: GRACERY.ref,
      lat: GRACERY.location.lat,
      lng: GRACERY.location.lng,
      address: null,
    });
    expect(Date.parse(created.body.coordsFetchedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(JSON.stringify(created.body)).not.toContain("Namdaemun");
    expect(f.places.calls).toEqual([{ method: "details", arg: GRACERY.ref }]);

    // Saving it again without a new place costs no lookup; another place moves the pin.
    const id = created.body.id;
    await f.call(OWNER, "PATCH", `${f.base}/stays/${id}`, { ...newStay, placeRef: GRACERY.ref });
    expect(f.places.calls).toHaveLength(1);
    const moved = await f.call(OWNER, "PATCH", `${f.base}/stays/${id}`, { placeRef: HOSTEL.ref });
    expect(moved.body).toMatchObject({ placeRef: HOSTEL.ref, lat: HOSTEL.location.lat });

    // Unlinking the place drops the coordinates that came with it.
    const unlinked = await f.call(OWNER, "PATCH", `${f.base}/stays/${id}`, { placeRef: null });
    expect(unlinked.body).toMatchObject({ placeRef: null, lat: null, lng: null, coordsFetchedAt: null });
  });
});
