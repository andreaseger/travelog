import { expect, test } from "vite-plus/test";
import { parseTime } from "./time.ts";

test("a time is read however it is typed, on the 24-hour clock", () => {
  const read = (...texts: string[]) => texts.map(parseTime);
  expect(read("9", "09", "930", "0930", "9:30", "09:30", "9.30", " 9 30 ")).toEqual([
    "09:00",
    "09:00",
    "09:30",
    "09:30",
    "09:30",
    "09:30",
    "09:30",
    "09:30",
  ]);
  expect(read("0", "000", "130", "19", "2359")).toEqual(["00:00", "00:00", "01:30", "19:00", "23:59"]);
});

test("what is no time is refused, not guessed", () => {
  for (const text of ["", "24", "2400", "960", "9:5", "93", "12345", "9 pm", "nine"])
    expect(parseTime(text), text).toBe(null);
});
