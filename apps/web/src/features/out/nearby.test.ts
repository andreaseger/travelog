import { expect, test } from "vite-plus/test";
import type { DestinationIdea } from "../../data/day.ts";
import { nearby } from "./nearby.ts";

const NAMBA = { lat: 34.6664, lng: 135.5011 };
const TODAY = "2026-12-23";
const idea = (
  name: string,
  at: { lat: number; lng: number } | null,
  ...visits: [date: string, status: string][]
) =>
  ({
    id: name,
    name,
    lat: at?.lat ?? null,
    lng: at?.lng ?? null,
    visits: visits.map(([date, status]) => ({ entryId: `${name}-${date}`, date, dayNumber: 1, status })),
  }) as unknown as DestinationIdea;

test("lists what isn't on the day, nearest first, with the Visit that would move", () => {
  const near = { lat: 34.6687, lng: 135.5013 };
  const far = { lat: 34.7053, lng: 135.4896 };
  const spots = nearby(
    [
      idea("far", far),
      idea("nowhere", null),
      idea("on the day", near, [TODAY, "planned"]),
      idea("done before", near, ["2026-12-22", "done"]),
      idea("tomorrow", near, ["2026-12-21", "planned"], ["2026-12-24", "planned"]),
      idea("skipped before", NAMBA, ["2026-12-22", "skipped"]),
    ],
    TODAY,
    NAMBA,
  );
  expect(spots.map((s) => [s.idea.name, s.visit?.date ?? null])).toEqual([
    ["skipped before", null],
    ["tomorrow", "2026-12-24"],
    ["far", null],
    ["nowhere", null],
  ]);
  expect(spots[1]!.meters).toBeGreaterThan(200);
  expect(spots[1]!.meters).toBeLessThan(300);
  expect(spots[3]!.meters).toBeNull();
});
