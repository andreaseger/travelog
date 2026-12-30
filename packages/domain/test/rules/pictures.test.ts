import { expect, test } from "bun:test";
import { pictureUrl, unsplashLink } from "../../src/rules/index.ts";

test("a size of a picture keeps what Unsplash put into the address", () => {
  const url = new URL(pictureUrl({ url: "https://images.unsplash.com/photo-1?ixid=M3w&ixlib=rb" }, 800, 400));
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    ixid: "M3w",
    ixlib: "rb",
    w: "800",
    h: "400",
  });
});

test("a link to Unsplash says where it comes from", () => {
  expect(unsplashLink("https://unsplash.com/@mina")).toBe(
    "https://unsplash.com/@mina?utm_source=travelog&utm_medium=referral",
  );
});
