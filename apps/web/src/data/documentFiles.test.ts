import { describe, expect, test } from "vite-plus/test";
import { documentsToKeep } from "./documentFiles.ts";
import type { Document } from "./documents.ts";

const doc = (id: string, ownerType: Document["ownerType"], ownerId: string, size: number | null = 10) =>
  ({ id, ownerType, ownerId, size }) as Document;

type Args = Parameters<typeof documentsToKeep>;
const overview = {
  trip: { startDate: "2026-12-01", endDate: "2026-12-31" },
  stops: [
    {
      id: "osaka",
      arriveDate: "2026-12-08",
      departDate: "2026-12-12",
      stays: [{ id: "inn", checkInDate: "2026-12-08", checkOutDate: "2026-12-12" }],
    },
    {
      id: "kyoto",
      arriveDate: "2026-12-12",
      departDate: "2026-12-20",
      stays: [{ id: "machiya", checkInDate: "2026-12-12", checkOutDate: "2026-12-20" }],
    },
    {
      id: "tokyo",
      arriveDate: "2026-12-20",
      departDate: "2026-12-31",
      stays: [{ id: "tower", checkInDate: "2026-12-20", checkOutDate: "2026-12-31" }],
    },
  ],
  legs: [
    {
      fromStopId: "osaka",
      toStopId: "kyoto",
      rides: [{ optionId: "train" }],
      selected: { segments: [{ departDate: "2026-12-12", arriveDate: "2026-12-12" }] },
    },
  ],
} as unknown as Args[1];
const ideas = [
  { id: "castle", visits: [{ date: "2026-12-05" }, { date: "2026-12-11" }] },
  { id: "museum", visits: [{ date: "2026-12-25" }] },
] as unknown as Args[2];
const TODAY = "2026-12-10";
const keep = (documents: Document[], budget?: number) =>
  documentsToKeep(documents, overview, ideas, TODAY, budget).map((d) => d.id);

describe("documentsToKeep", () => {
  test("the next seven days, nearest first", () => {
    expect(
      keep([
        doc("next stay", "stay", "machiya"),
        doc("ticket", "legOption", "train"),
        doc("castle", "idea", "castle"),
        doc("this stay", "stay", "inn"),
        doc("insurance", "trip", "trip"),
        doc("later stay", "stay", "tower"),
        doc("later visit", "idea", "museum"),
        doc("another way there", "legOption", "bus"),
      ]),
    ).toEqual(["this stay", "insurance", "castle", "next stay", "ticket"]);
  });

  test("what doesn't fit is left out, and a smaller one after it still comes along", () => {
    const documents = [
      doc("small", "stay", "inn", 40),
      doc("big", "idea", "castle", 100),
      doc("fits", "stay", "machiya", 50),
    ];
    expect(keep(documents, 100)).toEqual(["small", "fits"]);
  });

  test("a file of unknown size counts, so many of them don't fill the phone", () => {
    const unknown = Array.from({ length: 40 }, (_, i) => doc(String(i), "stay", "inn", null));
    expect(keep(unknown).length).toBe(25);
  });
});
