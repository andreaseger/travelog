import { expect, test } from "bun:test";
import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { fillCoordinates } from "../src/services/upkeep.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

test("places saved without coordinates get them; ones that have them are left alone", async () => {
  const places = fakePlaces([{ ref: "google:cafe", name: "Cafe", location: { lat: 37.5, lng: 127 } }]);
  const f = await routeFixture({ places });
  const idea = async (name: string, fields: Record<string, unknown>) =>
    (await f.call(OWNER, "POST", `${f.base}/destinations/${f.seoulD.id}/ideas`, { name, ...fields })).body
      .id as string;
  const bare = await idea("Bare ref", { placeRef: "google:cafe" });
  const placed = await idea("Has a spot", { placeRef: "google:cafe", lat: 1, lng: 2 });
  const gone = await idea("Gone", { placeRef: "google:gone" });
  const foreign = await idea("Other source", { placeRef: "amap:B0FF" });

  expect(await fillCoordinates(f.db, places)).toEqual({ filled: 1, failed: 1 });
  const at = (id: string) => {
    const { lat, lng } = f.db.select().from(schema.idea).where(eq(schema.idea.id, id)).get()!;
    return [lat, lng];
  };
  expect(at(bare)).toEqual([37.5, 127]);
  expect(at(placed)).toEqual([1, 2]);
  expect(at(gone)).toEqual([null, null]);
  expect(at(foreign)).toEqual([null, null]);
});
