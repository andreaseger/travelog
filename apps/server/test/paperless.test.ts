import { expect, test } from "bun:test";
import { createPaperless } from "../src/integrations/paperless.ts";

const TOKEN = "made-up-token";
type Asked = { url: URL; init: RequestInit };

/** The adapter on answers made up here, and what it asked for. */
function client(answer: (asked: Asked) => Response) {
  const asked: Asked[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    asked.push({ url: new URL(url), init });
    return answer(asked.at(-1)!);
  }) as unknown as typeof fetch;
  return { asked, paperless: createPaperless({ url: "http://paperless:8000/sub", token: TOKEN }, fetchFn) };
}

test("search words are sent as they are, with the token and the API version", async () => {
  const { asked, paperless } = client(() => Response.json({ results: [] }));
  await paperless.documents({ text: 'a & tag:x "OR" *', limit: 5 });
  const { url, init } = asked[0]!;
  expect(url.pathname).toBe("/sub/api/documents/");
  expect(url.searchParams.get("text")).toBe('a & tag:x "OR" *');
  expect(url.searchParams.has("query")).toBe(false);
  expect(init.headers).toMatchObject({
    authorization: `Token ${TOKEN}`,
    accept: "application/json; version=10",
  });
});

test("failures are told in words, without what Paperless answered or the token", async () => {
  const problem = async (answer: () => Response) => {
    const { paperless } = client(answer);
    return paperless.tags().then(
      () => "none",
      (err: Error) => err.message,
    );
  };
  const secret = `PRIVATE title ${TOKEN}`;
  expect(await problem(() => new Response(secret, { status: 401 }))).toContain("token");
  expect(await problem(() => new Response(secret, { status: 403 }))).toContain("right");
  expect(await problem(() => new Response(secret, { status: 500 }))).toBe(
    "Paperless answered with an error (500)",
  );
  expect(await problem(() => new Response(secret))).toContain("isn't Paperless");
  expect(
    await problem(() => {
      throw new Error(secret);
    }),
  ).toBe("Paperless can't be reached");
});

test("the token never follows a redirect", async () => {
  const { asked, paperless } = client(() =>
    Response.redirect("https://elsewhere.example.com/api/tags/", 302),
  );
  expect(paperless.tags()).rejects.toThrow("PAPERLESS_URL leads to another address");
  expect(asked).toHaveLength(1);
  expect(asked[0]!.init.redirect).toBe("manual");
});

test("images come as they are, of anything else the PDF Paperless made", async () => {
  const { asked, paperless } = client(() => new Response("x", { headers: { "content-type": "image/png" } }));
  await paperless.file(7, "image/png");
  await paperless.file(7, "image/heic");
  expect(asked.map((a) => a.url.pathname + a.url.search)).toEqual([
    "/sub/api/documents/7/preview/?original=true",
    "/sub/api/documents/7/preview/",
  ]);
});
