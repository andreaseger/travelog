import { describe, expect, test } from "bun:test";
import { defaultOptionTitle, legFlies, legModes, legOptionModes } from "../../src/rules/modes.ts";

const ferryThenTrain = [{ mode: "ferry" as const }, { mode: "train" as const }];

describe("legOptionModes", () => {
  test("its Segments' modes in order, whatever it is tagged with", () => {
    expect(legOptionModes({ mode: null, segments: ferryThenTrain })).toEqual(["ferry", "train"]);
    expect(legOptionModes({ mode: "train", segments: [{ mode: "train" }, { mode: "bus" }] })).toEqual([
      "train",
      "bus",
    ]);
    expect(legOptionModes({ mode: "train", segments: [{ mode: "car" }] })).toEqual(["car"]);
  });

  test("the tag without any Segments, or nothing", () => {
    expect(legOptionModes({ mode: "train", segments: [] })).toEqual(["train"]);
    expect(legOptionModes({ mode: null, segments: [] })).toEqual([]);
  });

  test("a title nobody gave names each mode once", () => {
    const segments = [{ mode: "train" as const }, { mode: "train" as const }, { mode: "bus" as const }];
    expect(defaultOptionTitle({ mode: "train", segments })).toBe("Train + Bus");
    expect(defaultOptionTitle({ mode: "train", segments: [] })).toBe("Train");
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

  const mixed = (id: string, mode: "train" | "flight" | null, ...modes: ("train" | "bus" | "flight")[]) => ({
    id,
    mode,
    bookingStatus: "planned" as const,
    segments: modes.map((mode) => ({ mode })),
  });
  const shown = (...args: Parameters<typeof legModes>) => {
    const { modes, tentative } = legModes(...args);
    return { modes, flies: legFlies({ modes, modesTentative: tentative }) };
  };

  test("a change from train to train is said once, a cancelled choice still shows", () => {
    const option = mixed("a", "train", "train", "train", "bus");
    expect(legModes([option], "a")).toEqual({ modes: ["train", "bus"], tentative: false });
    expect(legModes([{ ...option, bookingStatus: "cancelled" }], "a").modes).toEqual(["train", "bus"]);
  });

  test("a flight with the train to the airport flies, chosen or not", () => {
    const options = [mixed("a", "flight", "train", "flight")];
    expect(shown(options, "a")).toEqual({ modes: ["train", "flight"], flies: true });
    expect(shown(options, null)).toEqual({ modes: ["flight"], flies: true });
  });
});
