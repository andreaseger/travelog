import type { HopMode } from "@travelog/domain/schema";
import { fold } from "@travelog/domain/rules";
import { TYPES } from "./google-places.ts";
import { resolveLinkWithSearch } from "./maps-link.ts";
import { guideUrl, listingsIn } from "./wikitext.ts";
import {
  IntegrationError,
  type AppReleases,
  type EurRate,
  type FoundGuide,
  type Guide,
  type GuideProvider,
  type LatLng,
  type OpeningHours,
  type PaperlessClient,
  type PaperlessDocument,
  type PaperlessTag,
  type PaperlessTask,
  type PictureProvider,
  type PlaceDetails,
  type PlaceKind,
  type PlaceProvider,
  type RatesProvider,
  type RoutePair,
  type RouteResult,
  type RoutesProvider,
  type TransitLine,
  type TransitLinesProvider,
} from "./types.ts";

// In-memory providers for tests (and for running the app without Google). They behave like the
// real adapters and record every call, so tests can check what was asked and how often.

export type FakePlace = {
  ref: string;
  name: string;
  /** Names by language, e.g. { ja: "築地場外市場" }. */
  localNames?: Record<string, string>;
  location: LatLng | null;
  types?: string[];
  primaryType?: string | null;
  address?: string | null;
  /** ISO country code, e.g. "CN". */
  countryCode?: string | null;
  openingHours?: OpeningHours | null;
  website?: string | null;
  phone?: string | null;
};

export type FakePlaces = PlaceProvider & {
  places: Map<string, FakePlace>;
  calls: { method: string; arg: string }[];
  /** Every Autocomplete request in full: where it was biased to and which types it asked for. */
  autocompletes: { input: string; session: string; near?: LatLng; kind?: PlaceKind }[];
};

/** What place search finds on the e2e server (E2E=1), which never asks a real source. All made up. */
export const E2E_PLACES: FakePlace[] = [
  {
    ref: "google:e2e-lantern-cafe",
    name: "Lantern Alley Café",
    localNames: { ja: "提灯横丁カフェ" },
    location: { lat: 34.6679, lng: 135.5023 },
    types: ["cafe"],
    primaryType: "cafe",
    address: "1-2 Lantern Alley, Osaka",
    countryCode: "JP",
  },
  {
    ref: "google:e2e-lantern-museum",
    name: "Lantern Museum",
    localNames: { ja: "提灯博物館" },
    location: { lat: 34.6812, lng: 135.4959 },
    types: ["museum"],
    primaryType: "museum",
    address: "8 River Street, Osaka",
    countryCode: "JP",
  },
  {
    ref: "google:e2e-harbour-hotel",
    name: "Harbour Light Hotel",
    localNames: { ja: "港の灯ホテル" },
    location: { lat: 34.6545, lng: 135.4312 },
    types: ["lodging", "hotel"],
    primaryType: "hotel",
    address: "3-4 Harbour Street, Osaka",
    countryCode: "JP",
    website: "https://harbour-light.example.com",
    phone: "+81 6 0000 0000",
  },
];

/** Places matched by a case-insensitive substring of the name. Short links resolve via `links`. */
export function fakePlaces(
  places: FakePlace[],
  links: Record<string, string> = {},
  source = "google",
): FakePlaces {
  const byRef = new Map(places.map((p) => [p.ref, p]));
  const calls: { method: string; arg: string }[] = [];
  const autocompletes: FakePlaces["autocompletes"] = [];
  const find = (ref: string) => {
    const place = byRef.get(ref);
    if (!place) throw new IntegrationError(`Google Places answered 404: ${ref} not found`, 502, 404);
    return place;
  };
  const match = (query: string) => {
    const q = query.toLowerCase();
    return [...byRef.values()]
      .filter((p) => p.name.toLowerCase().includes(q))
      .map((p) => ({
        ref: p.ref,
        name: p.name,
        address: p.address ?? null,
        location: p.location,
        types: p.types ?? [],
      }));
  };
  const search = async (query: string) => {
    calls.push({ method: "search", arg: query });
    return match(query);
  };
  const nameIn = (p: FakePlace, language?: string) => (language && p.localNames?.[language]) || p.name;
  return {
    owns: (ref) => ref.startsWith(`${source}:`),
    places: byRef,
    calls,
    autocompletes,
    search,
    async autocomplete(input, session, near, kind = "any") {
      const types = TYPES[kind];
      calls.push({ method: "autocomplete", arg: input });
      autocompletes.push({ input, session, near, kind });
      return match(input)
        .filter((p) => !types?.length || p.types.some((t) => types.includes(t)))
        .map((p) => ({
          ref: p.ref,
          mainText: p.name,
          secondaryText: p.address,
          types: p.types,
          ...(source === "google" ? {} : { location: p.location }),
        }));
    },
    async details(ref, options = {}) {
      calls.push({ method: "details", arg: ref });
      const p = find(ref);
      return {
        ref: p.ref,
        name: nameIn(p, options.language),
        location: p.location,
        types: p.types ?? [],
        primaryType: p.primaryType ?? null,
        address: p.address ?? null,
        googleMapsUri: `https://maps.google.com/?q=place_id:${p.ref.slice("google:".length)}`,
        openingHours: p.openingHours ?? null,
        utcOffsetMinutes: null,
        website: p.website ?? null,
        phone: p.phone ?? null,
      } satisfies PlaceDetails;
    },
    async basics(ref, options = {}) {
      calls.push({ method: "basics", arg: ref });
      const p = find(ref);
      return {
        ref: p.ref,
        name: nameIn(p, options.language),
        location: p.location,
        types: p.types ?? [],
        primaryType: p.primaryType ?? null,
      };
    },
    async area(ref, options = {}) {
      calls.push({ method: "area", arg: ref });
      const p = find(ref);
      return {
        ref: p.ref,
        location: p.location,
        countryCode: p.countryCode ?? null,
        name: nameIn(p, options.language),
      };
    },
    async coordinates(ref) {
      calls.push({ method: "coordinates", arg: ref });
      return byRef.get(ref)?.location ?? null;
    },
    resolveLink: (url, options) => resolveLinkWithSearch(url, fakeFetch(links), search, options),
  };
}

/** A fetch that answers each listed URL with a redirect to its target, and 404 otherwise. */
export function fakeFetch(redirects: Record<string, string>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : input.toString();
    const location = redirects[url];
    return location
      ? new Response(null, { status: 302, headers: { location } })
      : new Response("not found", { status: 404 });
  }) as typeof fetch;
}

export type FakeRoutes = RoutesProvider & { calls: { mode: HopMode; pairs: RoutePair[] }[] };

/** Answers every pair with `answer(pair, mode)`; null means "no route in this mode". */
export function fakeRoutes(
  answer: (pair: RoutePair, mode: HopMode) => RouteResult | null,
  { source = "google", supports = () => true }: Partial<Pick<RoutesProvider, "source" | "supports">> = {},
): FakeRoutes {
  const calls: { mode: HopMode; pairs: RoutePair[] }[] = [];
  return {
    calls,
    source,
    supports,
    async durations(pairs, mode) {
      calls.push({ mode, pairs });
      return pairs.map((p) => answer(p, mode));
    },
  };
}

/** The exchange rates of the e2e server, per euro. */
export const E2E_RATES = { JPY: 160, KRW: 1600, CHF: 0.95, USD: 1.1 };

export type FakeRates = RatesProvider & { calls: { date: string; currencies: string[] }[] };

/** Rates per currency, the same on every date (`date` in the answer is the asked date). */
export function fakeRates(rates: Record<string, number>): FakeRates {
  const calls: { date: string; currencies: string[] }[] = [];
  return {
    calls,
    async eurRates(date, currencies) {
      calls.push({ date, currencies });
      const out: Record<string, EurRate> = {};
      for (const c of currencies) if (rates[c]) out[c] = { rate: rates[c], date };
      return out;
    },
  };
}

/** The public transport of every city on the e2e server: one made-up line through Osaka. */
export const E2E_TRANSIT_LINES: TransitLine[] = [
  {
    mode: "subway",
    ref: "L",
    name: "Lantern Line",
    colour: "#c8102e",
    paths: [
      [
        [135.4959, 34.7024],
        [135.5023, 34.6679],
      ],
    ],
  },
];

export type FakeTransitLines = TransitLinesProvider & {
  calls: LatLng[];
  /** Set it to have the source refuse. */
  failing: boolean;
};

export function fakeTransitLines(lines: TransitLine[]): FakeTransitLines {
  const calls: LatLng[] = [];
  return {
    calls,
    failing: false,
    async linesAround(at) {
      calls.push(at);
      if (this.failing) throw new IntegrationError("Overpass answered 504", 502, 504);
      return lines;
    },
  };
}

/** A guide made of wikitext, by the title of each of its pages: the city's first, then its districts. */
export function guideFrom(location: LatLng | null, pages: Record<string, string>): Guide {
  const title = Object.keys(pages)[0]!;
  const listings = Object.entries(pages).flatMap(([page, text]) => listingsIn(page, text));
  return { title, url: guideUrl(title), location, listings };
}

/** The travel guide of the e2e server, for the demo Trip's Osaka. All made up. */
export const E2E_GUIDES: Guide[] = [
  guideFrom(
    { lat: 34.69, lng: 135.5 },
    {
      Osaka: `
== See ==
* {{see|name=Lantern Festival Grounds|alt=提灯祭り会場; Chōchin Matsuri Kaijō|lat=34.6901|long=135.5102|hours=Daily 10:00-22:00|price=Free|url=https://lanterns.example.com/|content=Thousands of paper lanterns hang over the old '''canal''' in summer. Come after dark.}}
* {{see|name=Moon Bridge|alt=月の橋|content=A steep wooden bridge that nobody has put on a map yet.}}
== Do ==
* {{do|name=River Boat Ride|lat=34.6931|long=135.5041|price=¥1500|content=An hour on the water between the bridges.}}
== Sleep ==
* {{sleep|name=Paper Crane Hostel|alt=折り鶴ホステル|lat=34.7011|long=135.4971|content=Bunks and a roof terrace.}}`,
      "Osaka/Minami": `
== See ==
=== Museums ===
* {{see|name=Lantern Museum|alt=提灯博物館|lat=34.6812|long=135.4959|hours=09:30-17:00, closed on Mondays|price=¥600|content=How lanterns are made, with a workshop on Sundays.}}
* {{see|name=Museum of Umbrellas|alt=傘の博物館|lat=34.6672|long=135.5011|content=Small and odd.}}
=== Temples ===
* {{see|name=Maple Gate Temple|alt=紅葉門寺|lat=34.6592|long=135.5061|hours=06:00-17:00|content=The garden is best in November.}}
== Eat ==
* {{eat|name=Okonomiyaki Hana|alt=お好み焼き 花|lat=34.6683|long=135.5031|hours=11:00-23:00|price=¥900-1500|content=You fry it yourself at the table.}}
* {{eat|name=Corner Coffee House|lat=34.6701|long=135.5001|content=Thick toast until noon.}}`,
    },
  ),
];

export type FakeGuides = GuideProvider & {
  calls: string[];
  /** Set it to have the source refuse. */
  failing: boolean;
};

/** Finds a guide by its title; `others` is what any other name leads to. */
export function fakeGuides(guides: Guide[], others: FoundGuide["others"] = []): FakeGuides {
  const calls: string[] = [];
  const fake: FakeGuides = {
    calls,
    failing: false,
    async find(name) {
      calls.push(`find ${name}`);
      if (fake.failing) throw new IntegrationError("Wikivoyage isn't answering. Try again in a few minutes.");
      const found = guides.find((g) => g.title === name);
      return found ? { title: found.title, others: [] } : { title: null, others };
    },
    async page(title) {
      calls.push(`page ${title}`);
      if (fake.failing) throw new IntegrationError("Wikivoyage isn't answering. Try again in a few minutes.");
      return guides.find((g) => g.title === title) ?? null;
    },
  };
  return fake;
}

export type FakeDocument = {
  id?: number;
  title: string;
  /** What Paperless read in it; also what stands on its pages. */
  text?: string;
  mime?: string;
  pages?: number;
  date?: string;
  tagIds?: number[];
  added?: string;
  /** Not shared with the Travelog user: as if it weren't there. */
  hidden?: boolean;
  file?: Uint8Array;
};

export type FakePaperless = PaperlessClient & {
  /** Puts a document in, as if it had come by email; with the travel tag unless it says otherwise. */
  add: (document: FakeDocument) => number;
  tagList: PaperlessTag[];
  uploads: { title: string; tagIds: number[]; mime: string }[];
  calls: string[];
  /** Set it to have Paperless be away. */
  down: boolean;
  /** Set it to have Paperless refuse to make tags. */
  mayTag: boolean;
  /** What becomes of the next uploads; without it they are read at the second look. */
  outcome: PaperlessTask | null;
};

/** Documents of the e2e server for the demo Trip; tests add their own. */
export const E2E_DOCUMENTS: FakeDocument[] = [
  { title: "Travel insurance", text: "Policy for Korea and Japan", pages: 3, date: "2026-11-20" },
  { title: "Salary slip", text: "Not for travelling", date: "2026-11-30", tagIds: [] },
];

const MAIN_TAG = 1;

export function fakePaperless(start: FakeDocument[] = []): FakePaperless {
  const docs = new Map<number, Required<Omit<FakeDocument, "file">> & { file?: Uint8Array }>();
  const tasks = new Map<string, { file: FakeDocument; looks: number; documentId?: number }>();
  let nextId = 100;
  const visible = (d: { hidden: boolean }) => !d.hidden;
  const show = (d: Required<Omit<FakeDocument, "file">>): PaperlessDocument => ({
    id: d.id,
    title: d.title,
    mime: d.mime,
    pages: d.mime.startsWith("image/") ? null : d.pages,
    date: d.date,
    tagIds: d.tagIds,
    added: d.added,
    modified: d.added,
  });
  const fake: FakePaperless = {
    tagList: [{ id: MAIN_TAG, name: "Travel", parent: null }],
    uploads: [],
    calls: [],
    down: false,
    mayTag: true,
    outcome: null,
    add(d) {
      const id = d.id ?? nextId++;
      docs.set(id, {
        text: "",
        mime: "application/pdf",
        pages: 1,
        date: "2026-12-03",
        tagIds: [MAIN_TAG],
        added: new Date(Date.now() + 1000).toISOString(),
        hidden: false,
        ...d,
        id,
      });
      return id;
    },
    async tags() {
      called("tags");
      return { tags: [...fake.tagList], version: "3.6.3" };
    },
    async createTag(name, parent) {
      called("createTag");
      if (!fake.mayTag) return null;
      if (fake.tagList.some((t) => t.name === name)) return "taken";
      const tag = { id: nextId++, name, parent };
      fake.tagList.push(tag);
      return tag;
    },
    async renameTag(id, name) {
      called("renameTag");
      fake.tagList = fake.tagList.map((t) => (t.id === id ? { ...t, name } : t));
      return true;
    },
    documents: async (query) => (await fake.documentsWithText(query)).map((d) => show(docs.get(d.id)!)),
    async documentsWithText({ text, tagId, addedAfter, ids, limit }) {
      called("documents");
      const words = fold(text ?? "").split(" ");
      return [...docs.values()]
        .filter(visible)
        .filter((d) => words.every((w) => fold(`${d.title} ${d.text}`).includes(w)))
        .filter((d) => tagId === undefined || d.tagIds.includes(tagId))
        .filter((d) => !addedAfter || d.added > addedAfter)
        .filter((d) => !ids || ids.includes(d.id))
        .sort((a, b) => b.added.localeCompare(a.added))
        .slice(0, limit)
        .map((d) => ({ ...show(d), text: d.text }));
    },
    async document(id) {
      called("document");
      const d = docs.get(id);
      return d && visible(d) ? { ...show(d), text: d.text } : null;
    },
    async fileSize(id) {
      called("fileSize");
      return docs.get(id)?.file?.length ?? 2048;
    },
    async file(id) {
      called("file");
      const d = docs.get(id);
      if (!d || !visible(d)) return null;
      const bytes = d.file ?? fakePdf(d.title, d.text, d.pages);
      return { body: new Blob([bytes as BlobPart]).stream(), mime: d.mime, size: bytes.length };
    },
    async upload(file, title, tagIds) {
      called("upload");
      fake.uploads.push({ title, tagIds, mime: file.type });
      const id = crypto.randomUUID();
      const bytes = new Uint8Array(await file.arrayBuffer());
      tasks.set(id, { file: { title, tagIds, mime: file.type, file: bytes }, looks: 0 });
      return id;
    },
    async task(id) {
      called("task");
      const task = tasks.get(id);
      if (!task) return { state: "unknown" };
      if (fake.outcome) return fake.outcome;
      if (task.looks++ < 1) return { state: "reading" };
      task.documentId ??= fake.add(task.file);
      return { state: "done", documentId: task.documentId };
    },
  };
  function called(what: string) {
    fake.calls.push(what);
    if (fake.down) throw new IntegrationError("Paperless can't be reached", 503);
  }
  for (const d of start) fake.add({ ...d, added: "2026-11-30T08:00:00.000Z" });
  return fake;
}

/** One release of the Android app; its "APK" is only a few letters. */
export const E2E_APP_RELEASES: AppReleases = {
  newest: async () => ({ version: "2026.12.4", assetId: 1, size: 12_400_000, sha256: null }),
  download: async () => new Blob(["apk"]).stream(),
};

/** A small real PDF: the title and the text on each of its pages. */
function fakePdf(title: string, text: string, pages: number): Uint8Array {
  const plain = (s: string) => s.replace(/[^\x20-\x7e]/g, "?").replace(/[\\()]/g, "\\$&");
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ");
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Kids[${kids}]/Count ${pages}>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  for (let page = 1; page <= pages; page++) {
    const lines = [title, "", ...text.split("\n"), "", `Page ${page} of ${pages}`];
    const content = `BT /F1 16 Tf 24 TL 60 760 Td ${lines.map((l) => `(${plain(l)}) Tj T*`).join(" ")} ET`;
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${3 + page * 2} 0 R>>`,
      `<</Length ${content.length}>>stream\n${content}\nendstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/** What stands in for a made-up photo; the server has it at /api/test/pictures/:id. */
export const drawing = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="${color}"/><circle cx="820" cy="260" r="110" fill="#fff" opacity=".7"/><path d="M0 800V560l320-220 260 200 220-140 400 260v140z" opacity=".35"/></svg>`;

/** Made-up photos; every search finds those with one of its words, "Nowhere" finds none. */
export const E2E_PICTURES = [
  { id: "osaka-canal", words: "osaka dotonbori", color: "#7a4b8c", photographer: "Mina Example" },
  { id: "osaka-castle", words: "osaka castle", color: "#4b7a5a", photographer: "Jo Sample" },
  { id: "seoul-palace", words: "seoul", color: "#8c5a4b", photographer: "Kim Sample" },
  { id: "kyoto-gates", words: "kyoto fushimi", color: "#b8542a", photographer: "Mina Example" },
];

export function fakePictures(origin: string, photos = E2E_PICTURES): PictureProvider & { picks: string[] } {
  const all = photos.map(({ words, ...photo }) => ({
    words: words.split(" "),
    picture: {
      ...photo,
      url: `${origin}/api/test/pictures/${photo.id}?ixid=made-up`,
      page: `https://unsplash.com/photos/${photo.id}`,
      alt: `A drawing for ${words}`,
      photographerUrl: `https://unsplash.com/@${photo.photographer.toLowerCase().replace(" ", "-")}`,
      reportTo: photo.id,
    },
  }));
  const picks: string[] = [];
  return {
    picks,
    async search(text) {
      const asked = text.toLowerCase().split(/\s+/);
      return all.filter(({ words }) => words.some((w) => asked.includes(w))).map((p) => p.picture);
    },
    photo: async (id) => all.find((p) => p.picture.id === id)?.picture ?? null,
    picked: async ({ reportTo }) => void picks.push(reportTo),
  };
}
