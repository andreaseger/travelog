import { describe, expect, test } from "vite-plus/test";
import { dropLineIndex, moveId } from "./reorder.ts";

const ids = ["a", "b", "c", "d"];

describe("moveId", () => {
  test("moves an item down and up", () => {
    expect(moveId(ids, "b", 3)).toEqual(["a", "c", "d", "b"]);
    expect(moveId(ids, "d", 0)).toEqual(["d", "a", "b", "c"]);
  });

  test("dropping in place keeps the order", () => {
    expect(moveId(ids, "c", 2)).toEqual(ids);
  });

  test("clamps out-of-range targets and ignores unknown ids", () => {
    expect(moveId(ids, "a", 99)).toEqual(["b", "c", "d", "a"]);
    expect(moveId(ids, "a", -1)).toEqual(ids);
    expect(moveId(ids, "x", 1)).toEqual(ids);
  });
});

describe("dropLineIndex", () => {
  test("moving down draws the line after the target row", () => {
    expect(dropLineIndex(1, 2)).toBe(3);
    expect(dropLineIndex(0, 3)).toBe(4);
  });

  test("moving up draws the line before the target row", () => {
    expect(dropLineIndex(3, 1)).toBe(1);
  });

  test("no line when the row would land where it is", () => {
    expect(dropLineIndex(2, 2)).toBeNull();
  });
});
