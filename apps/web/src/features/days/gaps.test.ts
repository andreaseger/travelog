import { expect, test } from "vite-plus/test";
import { gapsOf } from "./gaps.ts";

const minutes = (time: string) => +time.slice(0, 2) * 60 + +time.slice(3);
const AT = { lat: 39.9, lng: 116.4 };
type Item = Parameters<typeof gapsOf>[0][number];

/** `hop` is the way to it. */
const item = (key: string, kind: string, arrive: string, leave: string, more: Partial<Item> = {}) =>
  ({
    key,
    kind,
    leave,
    arriveMinutes: minutes(arrive),
    leaveMinutes: minutes(leave),
    anchor: null,
    hop: null,
    ...more,
  }) as Item;
const visit = (key: string, arrive: string, leave: string, hop = 0, status = "planned", idea = AT) =>
  item(key, "visit", arrive, leave, { hop: { minutes: hop }, entry: { status, idea } });
const found = (...items: Item[]) => [...gapsOf(items)].map(([key, gap]) => [key, gap.minutes, gap.from]);

test("an hour or more between two Visits, without the way there", () => {
  expect(
    found(
      visit("palace", "08:30", "13:00"),
      visit("park", "14:30", "16:30", 26),
      visit("duck", "19:30", "21:00", 25),
    ),
  ).toEqual([
    ["palace", 64, "13:00"],
    ["park", 155, "16:30"],
  ]);
  expect(found(visit("a", "09:00", "10:00"), visit("b", "11:20", "20:00", 21))).toEqual([]);
});

test("the rest of a day that ends before the evening, whether or not you go back to a Stay", () => {
  const last = visit("market", "15:00", "18:30");
  expect(found(last)).toEqual([["market", null, "18:30"]]);
  expect(found(last, item("stay:end", "stay", "18:50", "18:50"))).toEqual([["market", null, "18:30"]]);
  expect(found(visit("late", "15:00", "19:00"))).toEqual([]);
});

test("before a train there is time too; a check-in starts whenever you are there", () => {
  const train = item("train", "segment", "15:00", "17:00", { anchor: "15:00", hop: { minutes: 30 } });
  expect(found(visit("a", "10:00", "12:00"), train)).toEqual([["a", 150, "12:00"]]);
  expect(
    found(
      visit("a", "10:00", "12:00"),
      item("checkIn", "checkIn", "12:20", "12:20", { hop: { minutes: 20 } }),
    ),
  ).toEqual([]);
});

test("skipped Visits and loose notes take no time, a fixed note does, and no place has no surroundings", () => {
  const next = visit("b", "15:00", "20:00");
  const note = (anchor: string | null) =>
    item("n", "note", anchor ?? "11:00", anchor ?? "11:00", {
      anchor,
      entry: { status: "planned", idea: null },
    });
  const first = visit("a", "10:00", "11:00");
  expect(found(first, visit("s", "11:10", "11:10", 10, "skipped"), next)).toEqual([["a", 240, "11:00"]]);
  expect(found(first, note(null), next)).toEqual([["a", 240, "11:00"]]);
  expect(found(first, note("11:30"), next)).toEqual([]);
  expect(found(visit("a", "10:00", "11:00", 0, "planned", { lat: null, lng: null } as never), next)).toEqual(
    [],
  );
});
