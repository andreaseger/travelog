import { describe, expect, test } from "vite-plus/test";
import { stationCode, stripLabels } from "./routeStrip.ts";

const demo = ["Seoul", "Busan", "Fukuoka", "Osaka", "Tokyo"];
const china = [
  "Beijing",
  "Xi'an",
  "Chengdu",
  "Chongqing",
  "Zhangjiajie",
  "Guilin",
  "Yangshuo",
  "Hong Kong",
  "Shanghai",
  "Hangzhou",
  "Suzhou",
];

describe("stationCode", () => {
  test("is the first three letters of one word, or the initials of several", () => {
    expect(stationCode("Chengdu")).toBe("CHE");
    expect(stationCode("Xi'an")).toBe("XIA");
    expect(stationCode("Hong Kong")).toBe("HK");
    expect(stationCode("Ho Chi Minh City")).toBe("HCM");
    expect(stationCode("Ōsaka")).toBe("OSA");
  });
});

describe("stripLabels", () => {
  test("five short names in a wide bar all go under their stations", () => {
    const { mode, labels } = stripLabels(demo, 600);
    expect(mode).toBe("row");
    expect(labels.map((l) => l.text)).toEqual(demo);
    expect(labels.every((l) => l.row === "below" && l.anchor === "centre")).toBe(true);
  });

  test("eleven names alternate above and below, with the ends against the strip's edges", () => {
    const { mode, labels } = stripLabels(china, 640);
    expect(mode).toBe("alternate");
    expect(labels.map((l) => l.text)).toEqual(china);
    expect(labels.map((l) => l.row).slice(0, 3)).toEqual(["above", "below", "above"]);
    expect(labels[0]!.anchor).toBe("start");
    expect(labels.at(-1)!.anchor).toBe("end");
    // Two stations' room, so neighbours on the same row never touch.
    expect(labels[5]!.room).toBeCloseTo((2 * 640) / 11 - 8);
  });

  test("too little room for names gives codes, and less still gives none", () => {
    const fifteen = [...china, "Nanjing", "Qingdao", "Harbin", "Dalian"];
    const codes = stripLabels(fifteen, 260);
    expect(codes.mode).toBe("codes");
    expect(codes.labels[7]!.text).toBe("HK");
    const none = stripLabels(fifteen, 150);
    expect(none.mode).toBe("none");
    expect(none.labels.every((l) => l.text === "")).toBe(true);
  });

  test("before the bar is measured nothing is labelled", () => {
    expect(stripLabels(demo, 0).mode).toBe("none");
    expect(stripLabels([], 400).labels).toEqual([]);
  });
});
