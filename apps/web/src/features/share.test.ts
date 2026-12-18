import { describe, expect, test } from "vite-plus/test";
import { sharedItem } from "./share.ts";

describe("sharedItem", () => {
  test("Google Maps shares the place name and the link in one text", () => {
    expect(sharedItem({ text: "Onomichi Ramen Tsukasa\nhttps://maps.app.goo.gl/AbC123" })).toEqual({
      url: "https://maps.app.goo.gl/AbC123",
      text: "Onomichi Ramen Tsukasa",
    });
  });

  test("a url field wins over a link in the text, and the title is kept", () => {
    expect(
      sharedItem({ title: "Kappabashi", text: "see https://a.example/x", url: "https://b.example/y" }),
    ).toEqual({ url: "https://b.example/y", title: "Kappabashi", text: "see https://a.example/x" });
  });

  test("a link alone, with trailing punctuation dropped", () => {
    expect(sharedItem({ text: "Look: https://example.com/page)." })).toEqual({
      url: "https://example.com/page",
      text: "Look:",
    });
    expect(sharedItem({ text: "https://example.com/page" })).toEqual({ url: "https://example.com/page" });
  });

  test("a title that repeats the text or the link is left out", () => {
    expect(sharedItem({ title: "Tofu place", text: "Tofu place" })).toEqual({ text: "Tofu place" });
    expect(sharedItem({ title: "https://x.example", url: "https://x.example" })).toEqual({
      url: "https://x.example",
    });
  });

  test("plain text without a link is a note", () => {
    expect(sharedItem({ text: "  Takoyaki stand by the bridge " })).toEqual({
      text: "Takoyaki stand by the bridge",
    });
  });

  test("nothing shared", () => {
    expect(sharedItem({})).toBeNull();
    expect(sharedItem({ title: " ", text: "" })).toBeNull();
  });
});
