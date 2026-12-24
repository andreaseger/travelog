import { fold, SUGGESTION_KIND, type SuggestionKind } from "@travelog/domain/rules";
import type { GuideListing, LatLng } from "./types.ts";

// Reads the listings of a Wikivoyage page: {{see|name=…|lat=…}} and its siblings, wherever they stand
// under a heading. Anybody can edit these pages, so what comes out is plain text, checked numbers and
// http(s) addresses; markup that isn't known is dropped, not passed on. One page can be 2 MB and the server
// has one thread, so every pattern here must take time in proportion to the text: none may have two parts
// next to each other that match the same characters.

type Template = { name: string; args: string[]; params: Map<string, string>; at: number };

/** Longer than any real name, and what fits the ref an Idea keeps. */
const NAME_MAX = 150;
/** Longer than any real description, with its markup. */
const PARAM_MAX = 20_000;

/** The start of a listing. One at the start of a line is never inside another template. */
const LISTING = /\{\{ ?(see|do|buy|eat|drink|sleep|go|listing) ?[|\n]/iy;
function isOwnListing(text: string, at: number) {
  LISTING.lastIndex = at;
  if (!LISTING.test(text)) return false;
  let before = at - 1;
  while (before >= 0 && " *#:".includes(text[before]!)) before--;
  return before < 0 || text[before] === "\n";
}

/** The templates in a text that are not inside another one, with their parameters as written. */
export function templatesIn(text: string): Template[] {
  const found: Template[] = [];
  let depth = 0;
  let start = 0;
  let cuts: number[] = [];
  let links = 0;
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === "{{") {
      // Whatever was open wasn't closed: one missing "}}" must not take the rest of the page with it.
      if (depth > 0 && isOwnListing(text, i)) depth = 0;
      if (depth++ === 0) {
        start = i + 2;
        cuts = [];
        links = 0;
      }
      i++;
    } else if (two === "}}" && depth > 0) {
      if (--depth === 0) {
        const ends = [...cuts, i];
        const parts = ends.map((end, n) => text.slice(n === 0 ? start : ends[n - 1]! + 1, end));
        const [name = "", ...rest] = parts;
        const params = new Map<string, string>();
        const args: string[] = [];
        for (const part of rest) {
          const equals = part.indexOf("=");
          const key = part.slice(0, Math.max(0, equals)).trim();
          if (/^[\w -]+$/.test(key)) params.set(key.toLowerCase(), part.slice(equals + 1).trim());
          else args.push(part.trim());
        }
        found.push({ name: name.trim().toLowerCase(), args, params, at: start - 2 });
      }
      i++;
    } else if (depth === 1 && two === "[[") links++;
    else if (depth === 1 && two === "]]") links = Math.max(0, links - 1);
    else if (depth === 1 && links === 0 && text[i] === "|") cuts.push(i);
  }
  return found;
}

/** What a template inside a sentence says; one that isn't known says nothing. */
function spoken(source: string): string {
  const [template] = templatesIn(`{{${source}}}`);
  if (!template) return "";
  const { name, args, params } = template;
  const [first = "", second = ""] = args;
  if (name === "lang") return second;
  if (["station", "w", "iata", "phone", "nowrap"].includes(name)) return first;
  if (name === "marker" || (SUGGESTION_KIND as readonly string[]).includes(name))
    return params.get("name") ?? "";
  // {{km|5}}, {{jpy|2700}}, {{convert|5|mi}}
  if (/^[\d.,–-]+$/.test(first)) {
    if (name === "convert") return `${first} ${second}`;
    if (/^[a-z]{1,3}$/.test(name)) return `${first} ${name.length === 3 ? name.toUpperCase() : name}`;
  }
  return "";
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  thinsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  deg: "°",
  euro: "€",
  yen: "¥",
  pound: "£",
  times: "×",
  middot: "·",
};
const character = (code: number) =>
  code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : "";

/** Replaces the innermost matches until there are none left; markup nested deeper than this is a prank. */
function unnest(text: string, pattern: RegExp, replace: (inner: string) => string) {
  let before = "";
  for (let round = 0; round < 8 && before !== text; round++) {
    before = text;
    text = text.replace(pattern, (_, inner: string) => replace(inner));
  }
  return text;
}

/** Without footnotes; one that isn't closed stays as text. */
function withoutRefs(text: string): string {
  const open = /<ref\b[^<>]*>/gi;
  const close = /<\/ref\s*>/gi;
  let kept = "";
  let from = 0;
  for (let ref = open.exec(text); ref; ref = open.exec(text)) {
    let end = open.lastIndex;
    if (!ref[0].endsWith("/>")) {
      close.lastIndex = end;
      if (!close.test(text)) break;
      end = close.lastIndex;
    }
    kept += text.slice(from, ref.index);
    from = open.lastIndex = end;
  }
  return kept + text.slice(from);
}

/** Wikitext as one line of plain text. */
export function plainText(wikitext: string): string {
  let text = withoutRefs(wikitext.slice(0, PARAM_MAX).replace(/<!--[\s\S]*?(-->|$)/g, ""));
  text = unnest(text, /\{\{([^{}]*)\}\}/g, spoken);
  text = unnest(text, /\[\[([^[\]]*)\]\]/g, (inner) => {
    if (/^\s*(file|image|category)\s*:/i.test(inner)) return "";
    return inner.split("|").at(-1)!.replace(/^:/, "");
  });
  return (
    text
      .replace(/\[(?:https?:)?\/\/([^[\]]*)\]/gi, (_, link: string) => link.replace(/^\S*/, "").trim())
      .replace(/'{2,}/g, "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/?[a-z][^<>]*>/gi, "")
      // What is left of markup somebody didn't close.
      .replace(/\{\{|\}\}|\[\[|\]\]/g, "")
      .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex: string) => character(Number.parseInt(hex, 16)))
      .replace(/&#(\d{1,7});/g, (_, dec: string) => character(Number(dec)))
      .replace(/&([a-z]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
      .replace(/[\p{Cc}\p{Zs}\s]+/gu, " ")
      .replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .trim()
  );
}

/** An address a link may lead to, or null. */
export function webAddress(text: string | undefined): string | null {
  if (!text) return null;
  try {
    const url = new URL(text.trim());
    const web = url.protocol === "https:" || url.protocol === "http:";
    // A name in front of the host only serves to look like another site.
    return web && !url.username && !url.password && url.href.length <= 2000 ? url.href : null;
  } catch {
    return null;
  }
}

function position(lat: string | undefined, lng: string | undefined): LatLng | null {
  const [a, b] = [lat, lng].map((text) =>
    /^-?\d{1,3}(\.\d+)?$/.test(text?.trim() ?? "") ? Number(text) : Number.NaN,
  ) as [number, number];
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 && (a !== 0 || b !== 0) ? { lat: a, lng: b } : null;
}

const LETTER = /\p{L}/u;
const OTHER_LETTER = /(?!\p{Script=Latin})\p{L}/u;

/** "Calligraphy Street (书院门步行街)": a name, and in brackets the one in another script. */
function inBrackets(text: string): { name: string; local: string } | null {
  const [, name = "", local = ""] =
    /^([^(（]*\p{Script=Latin}[^(（]*)[(（]([^()（）]+)[)）]$/u.exec(text) ?? [];
  if (OTHER_LETTER.test(name) || !OTHER_LETTER.test(local)) return null;
  return { name: name.trim(), local: unsaid(local.trim()) };
}

/**
 * "云居寺 Yúnjūsì", "四川美术馆 (sì chuān měi shù guǎn)": what follows in the Latin alphabet says it again.
 * A brand stays: in front, or in capitals behind ("银河 SOHO").
 */
function unsaid(local: string): string {
  const [, name, said = ""] =
    /^(.*(?!\p{Script=Latin})\p{L}[)）]?)(?:\s+|\s?[(（])([\p{Script=Latin}\p{M}\s'’-]+)[)）]?$/u.exec(
      local,
    ) ?? [];
  return name && said !== said.toUpperCase() ? name : local;
}

/**
 * `alt` has the local name, often with how it is said: "西安碑林博物馆; Xī'ān Bēilín Bówùguǎn" or
 * "明治神宮 ''Meiji Jingū''". `local` is the part in another script, `other` the first name when all are
 * in the Latin alphabet: "Kölner Dom". `name` is what the listing itself is called.
 */
export function namesIn(alt: string, name = ""): { local: string | null; other: string | null } {
  // The way to say it is set in italics.
  const parts = plainText(
    alt.slice(0, 1000).replace(/''+[^']*''+/g, (said) => (OTHER_LETTER.test(said) ? said : ";")),
  )
    .split(/[;,、/]/)
    .map((part) => part.trim())
    .filter((part) => LETTER.test(part));
  const local = parts.find((part) => OTHER_LETTER.test(part))?.slice(0, NAME_MAX);
  if (!local) return { local: null, other: parts[0]?.slice(0, NAME_MAX) ?? null };
  const first = inBrackets(local)?.local ?? unsaid(local);
  // Its own name in front says nothing new: "Dongshuimen 东水门".
  const [, front, rest] = /^([^\p{Lo}]+) (.+)$/u.exec(first) ?? [];
  return { local: front && rest && fold(front) === fold(name) ? rest : first, other: null };
}

const SECTION_KIND: [RegExp, SuggestionKind][] = [
  [/^see\b/i, "see"],
  [/^do\b/i, "do"],
  [/^buy\b/i, "buy"],
  [/^eat\b/i, "eat"],
  [/^drink\b/i, "drink"],
  [/^sleep\b/i, "sleep"],
];
const isKind = (name: string): name is SuggestionKind =>
  (SUGGESTION_KIND as readonly string[]).includes(name);

/** The places a page lists to see, do, buy, eat, drink and sleep at, in its order. */
export function listingsIn(page: string, wikitext: string): GuideListing[] {
  const text = wikitext.replace(/<!--[\s\S]*?(-->|$)/g, "");
  const headings = [...text.matchAll(/^={2,5}[^=\n][^\n]*$/gm)].flatMap((match) => {
    const line = match[0].trimEnd();
    const level = /^=+/.exec(line)![0].length;
    if (!line.endsWith("=".repeat(level))) return [];
    return [{ at: match.index, level, title: plainText(line.slice(level, -level)).slice(0, NAME_MAX) }];
  });
  const found = new Map<string, GuideListing>();
  let next = 0;
  let path: { level: number; title: string }[] = [];
  for (const { name, params, at } of templatesIn(text)) {
    for (; next < headings.length && headings[next]!.at < at; next++) {
      const heading = headings[next]!;
      path = [...path.filter((h) => h.level < heading.level), heading];
    }
    if (!isKind(name) && name !== "listing") continue;
    const top = path[0]?.level === 2 ? path[0].title : "";
    const type = params.get("type")?.toLowerCase() ?? "";
    // A general {{listing}} is what its section is about; those of embassies and hospitals are not for here.
    const kind = isKind(name)
      ? name
      : isKind(type)
        ? type
        : type
          ? undefined
          : SECTION_KIND.find(([words]) => words.test(top))?.[1];
    const said = (key: string, max = 500) => plainText(params.get(key) ?? "").slice(0, max) || null;
    const title = said("name", NAME_MAX);
    if (!kind || !title) continue;
    const ref = guideRef(page, kind, title);
    // Listed twice under one name: the first has to do.
    if (found.has(ref)) continue;
    const { local, other } = namesIn(params.get("alt") ?? "", title);
    const inName = local ? null : inBrackets(title);
    found.set(ref, {
      ref,
      page,
      kind,
      name: inName?.name ?? title,
      localName: local ?? inName?.local ?? null,
      otherName: other,
      section:
        path
          .filter((h) => h.level > 2)
          .map((h) => h.title)
          .join(" · ") || null,
      location: position(params.get("lat"), params.get("long")),
      address: said("address"),
      directions: said("directions"),
      hours: said("hours"),
      price: said("price"),
      phone: said("phone", 200),
      website: webAddress(params.get("url")),
      description: said("content", 5000),
    });
  }
  return [...found.values()];
}

/** How an Idea refers to a listing: "wikivoyage:Tokyo/Asakusa#see/Senso-ji". */
export const GUIDE_REF = "wikivoyage:";
const guideRef = (page: string, kind: SuggestionKind, name: string) => `${GUIDE_REF}${page}#${kind}/${name}`;
export function parseGuideRef(ref: string): { page: string; name: string } | null {
  const match = /^wikivoyage:([^#]+)#[a-z]+\/(.+)$/.exec(ref);
  return match && { page: match[1]!, name: match[2]! };
}

export const GUIDE_WIKI = "https://en.wikivoyage.org/wiki/";
/** The page, or the listing on it, whose name is its anchor there. */
export const guideUrl = (page: string, name?: string) => {
  const encoded = (text: string) => encodeURIComponent(text.replaceAll(" ", "_"));
  return `${GUIDE_WIKI}${encoded(page).replaceAll("%2F", "/")}${name ? `#${encoded(name)}` : ""}`;
};
