import { describe, expect, test } from "bun:test";
import { legModes, legOptionModes } from "../../src/rules/modes.ts";

const ferryThenTrain = [{ mode: "ferry" as const }, { mode: "train" as const }];

describe("legOptionModes", () => {
  test("a tagged Leg Option shows its tag, even over its Segments", () => {
    expect(legOptionModes({ mode: "train", segments: [] })).toEqual(["train"]);
    expect(legOptionModes({ mode: "flight", segments: ferryThenTrain })).toEqual(["flight"]);
  });

  test("an untagged one shows its Segments' modes in order, or nothing", () => {
    expect(legOptionModes({ mode: null, segments: ferryThenTrain })).toEqual(["ferry", "train"]);
    expect(legOptionModes({ mode: null, segments: [] })).toEqual([]);
  });
});

describe("legModes", () => {
  const option = (id: string, mode: "train" | "bus" | null, bookingStatus = "idea" as const) => ({
    id,
    mode,
    bookingStatus,
    segments: mode ? [] : ferryThenTrain,
  });

  test("the selected Leg Option decides", () => {
    expect(legModes([option("a", "train"), option("b", "bus")], "b")).toEqual({
      modes: ["bus"],
      tentative: false,
    });
  });

  test("without a selection, every mode once, tentative, leaving out cancelled ones", () => {
    const options = [
      option("a", "train"),
      option("b", "bus"),
      option("c", null),
      { ...option("d", "bus"), bookingStatus: "cancelled" as const, mode: "bus" as const },
    ];
    expect(legModes(options, null)).toEqual({ modes: ["train", "bus", "ferry"], tentative: true });
    expect(legModes([{ ...option("x", "bus"), bookingStatus: "cancelled" }], null).modes).toEqual([]);
    expect(legModes([], null)).toEqual({ modes: [], tentative: true });
  });
});
