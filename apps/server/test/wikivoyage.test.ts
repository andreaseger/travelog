import { describe, expect, test } from "bun:test";
import { guideUrl, listingsIn, namesIn, webAddress } from "../src/integrations/wikitext.ts";
import { createWikivoyage } from "../src/integrations/wikivoyage.ts";

describe("Reading a page's listings", () => {
  test("the parts travellers look for, with their headings, not embassies and stations", () => {
    const listings = listingsIn(
      "Xi'an",
      `
==Get in==
* {{listing | name=Xi'an North Station | lat=34.3 | long=108.9}}
==See==
===Central Xi'an===
====Museums====
* {{see
| name=Beilin Museum | alt=西安碑林博物馆; Xī'ān Bēilín Bówùguǎn | url=http://beilin.example.cn/en | email=
| address=15 Sanxue St (碑林区) | lat=34.255 | long=108.948056 | directions=near [[Xi'an#Walls|the wall]]
| phone=+86 29 87210764 | hours=Mar-Nov: 08:00-18:30 | price=¥60
| content=''Steles''{{dead link|date=May 2026}}, about {{km|2}} away.<ref>{{cite web|url=x}}</ref> See [https://x.example the site] &amp; more.<!-- old {{see|name=No}} -->
}}
===Greater Xi'an===
* {{see|name=Banpo|lat=34.2|long=}}
==Eat==
* {{listing|name=Muslim Quarter|content=Lamb|image=[[File:Lamb|x.jpg]]}}
* {{listing|type=go|name=A bus}}
* {{eat|name=|content=Nameless}}
==Cope==
* {{listing|name=Hospital}}
`,
    );
    expect(listings.map((l) => [l.kind, l.name, l.section])).toEqual([
      ["see", "Beilin Museum", "Central Xi'an · Museums"],
      ["see", "Banpo", "Greater Xi'an"],
      ["eat", "Muslim Quarter", null],
    ]);
    expect(listings[0]).toEqual({
      ref: "wikivoyage:Xi'an#see/Beilin Museum",
      page: "Xi'an",
      kind: "see",
      name: "Beilin Museum",
      localName: "西安碑林博物馆",
      otherName: null,
      section: "Central Xi'an · Museums",
      location: { lat: 34.255, lng: 108.948056 },
      address: "15 Sanxue St (碑林区)",
      directions: "near the wall",
      hours: "Mar-Nov: 08:00-18:30",
      price: "¥60",
      phone: "+86 29 87210764",
      website: "http://beilin.example.cn/en",
      description: "Steles, about 2 km away. See the site & more.",
    });
    expect(listings[1]).toMatchObject({ location: null, hours: null, description: null });
  });

  test("positions that are no numbers, and what is written to do harm", () => {
    const [listing] = listingsIn(
      "Evil",
      `==See==
{{see|name=<b onclick="x()">Gate</b> &lt;script&gt;|lat=35°00'48.7"|long=135|url=javascript:alert(1)|content={{#invoke:x|{{{1}}}}} [[File:a.jpg|thumb|[[b]] c]]{{unclosed}}`,
    );
    expect(listing).toBeUndefined();
    const [closed] = listingsIn(
      "Evil",
      `{{see|name=<b onclick="x()">Gate</b>|lat=95|long=135|url=javascript:alert(1)}}`,
    );
    expect(closed).toMatchObject({ name: "Gate", location: null, website: null });
    const bad = [
      "https://google.com@evil.example/",
      "data:text/html,x",
      "//evil.example",
      "www.x.example",
      "",
    ];
    expect(bad.map(webAddress)).toEqual(bad.map(() => null));
  });

  test("no text keeps the server busy", () => {
    const n = 50_000;
    const spaces = " ".repeat(n);
    const listing = (text: string) => `{{see|name=X|content=${text}}}\n`;
    const pages = [
      "{{see|name=".repeat(n),
      "{{a|".repeat(n) + "}}".repeat(n),
      listing("[//a".repeat(n)).repeat(20),
      listing(`[//${spaces}`).repeat(20),
      listing("<ref>".repeat(n)).repeat(20),
      listing("<ref ".repeat(n)).repeat(20),
      listing("<ref>x</ref ".repeat(n)).repeat(20),
      listing("[[a|".repeat(n)).repeat(20),
      `{{see|${spaces}|name=X|${spaces}y${spaces}}}`,
      `{{see|name=X|alt=${"大 a".repeat(n)}!}}`,
      `{{see|name=X|alt=${"''a".repeat(n)}}}`,
      `{{see|name=${"a(".repeat(n)}}}`,
      `==${spaces}x\n==${spaces}`,
      "<!--".repeat(n),
      `${" ".repeat(50)}{{see|`.repeat(n),
    ];
    for (const page of pages) {
      const started = performance.now();
      listingsIn("Evil", page);
      expect(performance.now() - started, page.slice(0, 40)).toBeLessThan(1000);
    }
  });

  test("a long heading isn't copied into every place below it", () => {
    const heading = (marks: string) => `${marks}${"x".repeat(20_000)}${marks}\n`;
    const page = heading("==") + heading("===") + heading("====") + "* {{see|name=A}}\n";
    expect(JSON.stringify(listingsIn("X", page)).length).toBeLessThan(1000);
  });

  test("a listing that isn't closed takes only itself away", () => {
    const names = (text: string) => listingsIn("X", text).map((l) => l.name);
    const [a, c] = ["* {{see|name=A}}\n", "* {{see\n| name=C}}\n* {{eat|name=D}}"];
    expect(names(`${a}* {{see|name=B|content=never closed\n${c}`)).toEqual(["A", "C", "D"]);
    expect(names(`${a}* {{see|name=B|content=one brace}\n${c}`)).toEqual(["A", "C", "D"]);
    expect(names(`${a}<nowiki>{{</nowiki>\n${c}`)).toEqual(["A", "C", "D"]);
  });

  test("the local name, without how it is said", () => {
    const local = (alt: string) => namesIn(alt).local;
    expect(local("明治神宮 ''Meiji Jingū''")).toBe("明治神宮");
    expect(local("云居寺 Yúnjūsì")).toBe("云居寺");
    expect(local("北京富豪酒店; Běijīngfùháojiǔdiàn")).toBe("北京富豪酒店");
    expect(local("Shǒudūjùchǎng; 首都剧场")).toBe("首都剧场");
    expect(local("{{lang|ja|消防博物館}}")).toBe("消防博物館");
    expect(local("四川美术馆 (sì chuān měi shù guǎn)")).toBe("四川美术馆");
    expect(local("Huimin Street (回民街 Huímínjiē)")).toBe("回民街");
    expect(local("银河 SOHO")).toBe("银河 SOHO");
    expect(namesIn("Dongshuimen 东水门", "Dōngshuǐmén").local).toBe("东水门");
    expect(namesIn("JR 大阪駅", "Osaka Station").local).toBe("JR 大阪駅");
    expect(namesIn("Kölner Dom")).toEqual({ local: null, other: "Kölner Dom" });
    expect(listingsIn("X", "{{buy|name=Calligraphy Street (书院门步行街)}}")[0]).toMatchObject({
      name: "Calligraphy Street",
      localName: "书院门步行街",
    });
  });

  test("a listing's address on Wikivoyage", () => {
    expect(guideUrl("Tokyo/Asakusa", "Kappabashi Street?")).toBe(
      "https://en.wikivoyage.org/wiki/Tokyo/Asakusa#Kappabashi_Street%3F",
    );
  });
});

describe("Wikivoyage adapter", () => {
  type Reply = { status?: number; headers?: Record<string, string>; json: object };
  const page = (title: string, more: object = {}) => ({ ns: 0, title, ...more });
  const at = (lat: number, lon: number) => ({ coordinates: [{ lat, lon }] });
  const text = (content: string) => ({ revisions: [{ slots: { main: { content } } }] });
  const pages = (...list: object[]) => ({ json: { query: { pages: list } } });
  /** Replies in this order; one more request fails. */
  const answering = (...replies: Reply[]) => {
    const sent: { agent: string; query: URLSearchParams }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      sent.push({ agent: headers["user-agent"]!, query: new URL(url).searchParams });
      const reply = replies[sent.length - 1];
      if (!reply) throw new Error("no more replies");
      return new Response(JSON.stringify(reply.json), {
        status: reply.status ?? 200,
        headers: reply.headers,
      });
    }) as unknown as typeof fetch;
    return { sent, guide: createWikivoyage("test/1.0", fetchFn, 0) };
  };
  const NEAR = { lat: 39.78, lng: -89.65 };

  test("a big city comes with its districts, over several answers, in two kinds of requests", async () => {
    const { sent, guide } = answering(
      pages(page("Tokyo", { ...at(35.69, 139.69), ...text("==See==\n{{see|name=All of it}}") })),
      {
        json: {
          continue: { gapcontinue: "Tokyo/Ueno", continue: "gapcontinue||" },
          query: {
            pages: [
              page("Tokyo/Asakusa", {
                ...at(35.71, 139.79),
                ...text("{{see|name=Sensō-ji|lat=35.71|long=139.79}}"),
              }),
            ],
          },
        },
      },
      // The second one's minus is a typing mistake: that is in another ocean.
      pages(page("Tokyo/Ueno", { ...at(35.71, 139.77), ...text("{{see|name=Zoo|lat=35.71|long=-139.77}}") })),
    );
    expect(await guide.find("Tokyo", { lat: 35.7, lng: 139.7 })).toEqual({ title: "Tokyo", others: [] });
    const found = await guide.page("Tokyo");
    expect(found!.listings.map((l) => [l.page, l.name, l.location?.lng ?? null])).toEqual([
      ["Tokyo", "All of it", null],
      ["Tokyo/Asakusa", "Sensō-ji", 139.79],
      ["Tokyo/Ueno", "Zoo", null],
    ]);
    expect(sent).toHaveLength(3);
    expect(sent[2]!.query.get("gapcontinue")).toBe("Tokyo/Ueno");
    expect(sent.every((s) => s.agent === "test/1.0")).toBe(true);
  });

  test("a name several places have is the one close by", async () => {
    const { sent, guide } = answering(
      pages(page("Springfield", { pageprops: { disambiguation: "" } })),
      pages(
        page("Williamsville (Illinois)", at(39.95, -89.55)),
        page("Springfield (Illinois)", at(39.8, -89.64)),
      ),
    );
    expect((await guide.find("Springfield", NEAR)).title).toBe("Springfield (Illinois)");
    // Only about where it is.
    expect(sent[1]!.query.get("gsrsearch")).toBe("nearcoord:60km,39.78,-89.65 springfield");
  });

  test("a page about a namesake far away isn't it, and without one the pages around are offered", async () => {
    const { guide } = answering(
      pages(page("Paris", at(48.86, 2.35))),
      { json: {} },
      pages(page("Lincoln (Illinois)", at(40.15, -89.37)), page("Petersburg (Illinois)", at(40.01, -89.85))),
    );
    const found = await guide.find("Paris", NEAR);
    expect(found.title).toBeNull();
    expect(found.others.map((o) => [o.title, Math.round(o.km!)])).toEqual([
      ["Petersburg (Illinois)", 31],
      ["Lincoln (Illinois)", 48],
    ]);
  });

  test("a Destination without a position offers what the name can mean", async () => {
    const { guide } = answering(
      pages(page("Springfield", { pageprops: { disambiguation: "" } })),
      pages(page("Springfield", { links: [page("Springfield (Ohio)"), page("United States of America")] })),
    );
    expect(await guide.find("Springfield", null)).toEqual({
      title: null,
      others: [{ title: "Springfield (Ohio)", km: null }],
    });
  });

  test("it waits as long as it is told to, and leaves the guide alone after a failure", async () => {
    const { sent, guide } = answering(
      { status: 429, headers: { "retry-after": "0" }, json: {} },
      { json: { error: { code: "cirrussearch-too-busy-error", info: "Search is too busy" } }, status: 429 },
    );
    const failure = () =>
      guide.page("Nara").then(
        () => "",
        (err: Error) => err.message,
      );
    expect(await failure()).toBe("Wikivoyage gets too many requests from here. Try again in a few minutes.");
    expect(sent).toHaveLength(2);
    expect(await failure()).toContain("a moment ago");
    expect(sent).toHaveLength(2);
  });

  test("a title can't ask for something else", async () => {
    const { sent, guide } = answering(pages(page("User:X", { ns: 2 })));
    expect(await guide.page("User:X|Nara#x")).toBeNull();
    expect(sent[0]!.query.get("titles")).toBe("User:X Nara x");
  });
});
