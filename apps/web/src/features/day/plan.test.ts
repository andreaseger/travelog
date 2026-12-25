import { describe, expect, test } from "vite-plus/test";
import type { DayPlan } from "../../data/day.ts";
import {
  driverLine,
  formatDuration,
  movedKeys,
  orderOf,
  pickNextUp,
  recomputePlan,
  withEntry,
  type VisitItem,
} from "./plan.ts";

const stay = {
  id: "stay",
  name: "Namba Lantern Inn",
  lat: 34.6664,
  lng: 135.5011,
  placeRef: null,
  checkInDate: "2026-12-16",
  checkOutDate: "2026-12-23",
  checkInTime: "15:00",
  checkOutTime: "11:00",
  bookingStatus: "booked",
};

const visit = (
  id: string,
  lat: number,
  lng: number,
  extra: { status?: string; anchorTime?: string | null; durationMin?: number } = {},
) => ({
  id,
  kind: "visit",
  position: 0,
  afterBlock: null,
  anchorTime: extra.anchorTime ?? null,
  durationMin: null,
  status: extra.status ?? "planned",
  hopMode: null,
  hopMinutes: null,
  idea: { id: `idea-${id}`, name: id, lat, lng, placeRef: null, durationMin: extra.durationMin ?? 60 },
});

/** A day in Osaka built by the same rules the server uses. */
function osakaDay(entries: ReturnType<typeof visit>[]): DayPlan {
  const base = {
    date: "2026-12-18",
    start: "09:00",
    settings: { startTime: null, endTime: null, notes: "" },
    items: [
      { key: "stay:start", kind: "stay", stay },
      ...entries.map((entry) => ({ key: entry.id, kind: "visit", entry })),
      { key: "stay:end", kind: "stay", stay },
    ],
  } as unknown as DayPlan;
  return recomputePlan(base);
}

describe("pickNextUp", () => {
  test("is the first planned Visit after the last one marked done or skipped", () => {
    const plan = osakaDay([
      visit("umeda", 34.7053, 135.4896, { status: "done" }),
      visit("castle", 34.6873, 135.5262),
      visit("shinsekai", 34.6525, 135.5063, { status: "skipped" }),
      visit("dinner", 34.6684, 135.5032),
    ]);
    expect(pickNextUp(plan.items)?.key).toBe("dinner");
  });

  test("is null when everything is done", () => {
    const plan = osakaDay([visit("umeda", 34.7053, 135.4896, { status: "done" })]);
    expect(pickNextUp(plan.items)).toBeNull();
  });

  test("passes over a Segment that has already left", () => {
    const segment = {
      key: "segment:s1",
      kind: "segment",
      arriveMinutes: 630,
      leaveMinutes: 850,
      segment: { id: "s1" },
    };
    const later = { key: "v", kind: "visit", entry: { status: "planned" } };
    const items = [segment, later] as unknown as DayPlan["items"];
    expect(pickNextUp(items, 600)?.key).toBe("segment:s1");
    expect(pickNextUp(items, 900)?.key).toBe("v");
  });
});

describe("recomputePlan", () => {
  const plan = osakaDay([
    visit("umeda", 34.7053, 135.4896),
    visit("shinsekai", 34.6525, 135.5063),
    visit("dinner", 34.6684, 135.5032, { anchorTime: "19:00" }),
  ]);

  test("moving a Visit changes the times after it, and an Anchor keeps its time", () => {
    const [, umeda, shinsekai, dinner, end] = orderOf(plan);
    const moved = recomputePlan(plan, { keys: ["stay:start", shinsekai!, umeda!, dinner!, end!] });
    const arrive = (p: DayPlan, key: string) => p.items.find((i) => i.key === key)!.arrive;
    expect(moved.items.map((i) => i.key)).toEqual(["stay:start", "shinsekai", "umeda", "dinner", "stay:end"]);
    expect(arrive(moved, "shinsekai")).not.toBe(arrive(plan, "shinsekai"));
    expect(arrive(moved, "shinsekai") < arrive(moved, "umeda")).toBe(true);
    expect(arrive(moved, "dinner")).toBe("19:00");
  });

  test("a skipped Visit takes no time and the Hop goes around it", () => {
    const skipped = recomputePlan(plan, { patch: { umeda: { status: "skipped" } } });
    const shinsekai = skipped.items.find((i) => i.key === "shinsekai")!;
    expect(skipped.items.find((i) => i.key === "umeda")!.hop).toBeNull();
    expect(shinsekai.arrive < plan.items.find((i) => i.key === "shinsekai")!.arrive).toBe(true);
  });

  test("reuses the Hops the server resolved for the same pair of places", () => {
    const withGoogle = {
      ...plan,
      items: plan.items.map((item) =>
        item.key === "umeda"
          ? { ...item, hop: { mode: "transit", minutes: 99, meters: 1, source: "google" } }
          : item,
      ),
    } as DayPlan;
    const again = recomputePlan(withGoogle);
    expect(again.items.find((i) => i.key === "umeda")!.hop).toMatchObject({ minutes: 99, source: "google" });
  });

  test("a Hop put back to the suggested mode follows the travel mode of the day", () => {
    const byTaxi = { ...plan, travelModes: { destinations: [], elsewhere: "taxi" } } as unknown as DayPlan;
    const mode = (p: DayPlan) => p.items.find((i) => i.key === "umeda")!.hop!.mode;
    const own = recomputePlan(byTaxi, { patch: { umeda: { hopMode: "car" } } });
    expect(mode(own)).toBe("car");
    expect(mode(recomputePlan(own, { patch: { umeda: { hopMode: null } } }))).toBe("taxi");
  });

  test("removing an entry drops it from the day", () => {
    expect(orderOf(recomputePlan(plan, { remove: "umeda" }))).not.toContain("umeda");
  });
});

test("an added Visit goes last, before coming back to the Stay", () => {
  const before = osakaDay([visit("umeda", 34.7053, 135.4896)]);
  const { entry } = before.items.find((i) => i.kind === "visit") as VisitItem;
  const after = withEntry(before, { ...entry, id: "new" });
  expect(orderOf(after).slice(-2)).toEqual(["new", "stay:end"]);
  expect(orderOf(withEntry(after, { ...entry, id: "new" }))).toEqual(orderOf(after));
});

test("the driver line is in the place's language", () => {
  expect(driverLine("ja")).toEqual({ text: "ここまでお願いします。", lang: "ja" });
  expect(driverLine("ko").text).toBe("여기로 가 주세요.");
  expect(driverLine("zh-Hans").lang).toBe("zh-Hans");
  expect(driverLine(null).lang).toBe("en");
});

test("durations read as minutes under an hour, else hours and minutes, and never wrap apart", () => {
  const plain = (minutes: number) => formatDuration(minutes).replaceAll("\u00a0", " ");
  expect(plain(35)).toBe("35 min");
  expect(plain(60)).toBe("1 h");
  expect(plain(155)).toBe("2 h 35");
  expect(plain(65)).toBe("1 h 05");
  expect(formatDuration(155)).not.toContain(" ");
});

describe("movedKeys: which entries a reorder moved, for their waiting mark", () => {
  const day = ["stay:start", "a", "b", "c", "d", "stay:end"];
  test("dragged down past two entries", () => {
    expect(movedKeys(day, ["stay:start", "b", "c", "a", "d", "stay:end"])).toEqual(["a"]);
  });
  test("dragged up past two entries", () => {
    expect(movedKeys(day, ["stay:start", "a", "d", "b", "c", "stay:end"])).toEqual(["d"]);
  });
  test("Move up or down swaps neighbours: both changed place", () => {
    expect(movedKeys(day, ["stay:start", "a", "c", "b", "d", "stay:end"])).toEqual(["b", "c"]);
  });
  test("the same order, or two separate moves, name nothing", () => {
    expect(movedKeys(day, day)).toEqual([]);
    expect(movedKeys(day, ["stay:start", "b", "a", "d", "c", "stay:end"])).toEqual([]);
  });
});
