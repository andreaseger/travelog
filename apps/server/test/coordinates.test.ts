import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { refreshCoordinates } from "../src/services/coordinates.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

test("coordinates older than two weeks are refreshed; ones unrefreshable for 30 days are removed", async () => {
  const places = fakePlaces([
    { ref: "google:moved", name: "Moved", location: { lat: 37.5, lng: 127.0 } },
    { ref: "google:fresh", name: "Fresh", location: { lat: 1, lng: 1 } },
  ]);
  const f = await routeFixture({ places });
  const idea = async (name: string, placeRef: string | null, coordsFetchedAt: string | null) => {
    const { body } = await f.call(OWNER, "POST", `${f.base}/destinations/${f.seoulD.id}/ideas`, {
      name,
      placeRef,
      lat: 37.4,
      lng: 126.9,
    });
    f.db.update(schema.idea).set({ coordsFetchedAt }).where(eq(schema.idea.id, body.id)).run();
    return body.id as string;
  };
  const moved = await idea("Moved", "google:moved", daysAgo(15));
  const fresh = await idea("Fresh", "google:fresh", daysAgo(3));
  const goneRecently = await idea("Gone recently", "google:gone", daysAgo(20));
  const goneLong = await idea("Gone long", "google:gone", daysAgo(31));
  const pinned = await idea("My pin", null, null);
  // A Stay with a place ref but never refreshed (e.g. entered by the agent).
  f.db.update(schema.stay).set({ placeRef: "google:moved" }).where(eq(schema.stay.id, f.seoulHotel.id)).run();

  const result = await refreshCoordinates(f.db, places);
  expect(result).toEqual({ refreshed: 2, cleared: 1, failed: 1 });

  const get = (id: string) => f.db.select().from(schema.idea).where(eq(schema.idea.id, id)).get()!;
  expect(get(moved)).toMatchObject({ lat: 37.5, lng: 127.0 });
  expect(Date.parse(get(moved).coordsFetchedAt!)).toBeGreaterThan(Date.now() - 60_000);
  expect(get(fresh)).toMatchObject({ lat: 37.4, lng: 126.9 });
  expect(get(goneRecently)).toMatchObject({ lat: 37.4, lng: 126.9 });
  expect(get(goneLong)).toMatchObject({ lat: null, lng: null, coordsFetchedAt: null });
  expect(get(pinned)).toMatchObject({ lat: 37.4, lng: 126.9, coordsFetchedAt: null });
  const stay = f.db.select().from(schema.stay).where(eq(schema.stay.id, f.seoulHotel.id)).get()!;
  expect(stay).toMatchObject({ lat: 37.5, lng: 127.0 });
  expect(stay.coordsFetchedAt).not.toBeNull();

  // Only Essentials lookups, one per place: "google:moved" served the Idea and the Stay table each once.
  expect(places.calls.every((c) => c.method === "coordinates")).toBe(true);
  expect(places.calls.map((c) => c.arg).sort()).toEqual(["google:gone", "google:moved", "google:moved"]);
});
