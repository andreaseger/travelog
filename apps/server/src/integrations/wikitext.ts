import { SUGGESTION_KIND, type SuggestionKind } from "@travelog/domain/rules";
import type { GuideListing, LatLng } from "./types.ts";

// Reads the listings of a Wikivoyage page: {{see|name=…|lat=…}} and its siblings, wherever they stand
// under a heading. Anybody can edit these pages, so what comes out is plain text, checked numbers and
// http(s) addresses; markup that isn't known is dropped, not passed on.

type Template = { name: string; args: string[]; params: Map<string, string>; at: number };

/** Longer than any real name, and what fits the ref an Idea keeps. */
const NAME_MAX = 150;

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
          const named = /^\s*([\w -]+?)\s*=([\s\S]*)$/.exec(part);
          if (named) params.set(named[1]!.toLowerCase(), named[2]!.trim());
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

/** Wikitext as one line of plain text. */
export function plainText(wikitext: string): string {
  let text = wikitext.replace(/<!--[\s\S]*?(-->|$)/g, "").replace(/<ref\b[^>]*?(\/>|>[\s\S]*?<\/ref>)/gi, "");
  text = unnest(text, /\{\{([^{}]*)\}\}/g, spoken);
  text = unnest(text, /\[\[([^[\]]*)\]\]/g, (inner) => {
    if (/^\s*(file|image|category)\s*:/i.test(inner)) return "";
    return inner.split("|").at(-1)!.replace(/^:/, "");
  });
  return (
    text
      .replace(/\[(?:https?:)?\/\/[^\s\]]*\s*([^\]]*)\]/gi, "$1")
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

/**
 * `alt` has the local name, often with how it is said: "西安碑林博物馆; Xī'ān Bēilín Bówùguǎn" or
 * "明治神宮 ''Meiji Jingū''". `local` is the part in another script, `other` the first name when all are
 * in the Latin alphabet: "Kölner Dom".
 */
export function namesIn(alt: string): { local: string | null; other: string | null } {
  // The way to say it is set in italics.
  const parts = plainText(alt.replace(/''+[^']*''+/g, (said) => (OTHER_LETTER.test(said) ? said : ";")))
    .split(/[;,、/]/)
    .map((part) => part.trim())
    .filter((part) => LETTER.test(part));
  const local = parts.find((part) => OTHER_LETTER.test(part));
  if (!local) return { local: null, other: parts[0]?.slice(0, NAME_MAX) ?? null };
  // "云居寺 Yúnjūsì": what follows in the Latin alphabet says it again. A brand in front stays.
  const said = /^(.*(?!\p{Script=Latin})\p{L}[)）]?)\s+[\p{Script=Latin}\p{M}\s'’-]+$/u.exec(local);
  return { local: (said?.[1] ?? local).slice(0, NAME_MAX), other: null };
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
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1[ \t]*$/gm)].map((match) => ({
    at: match.index,
    level: match[1]!.length,
    title: plainText(match[2]!),
  }));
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
    const { local, other } = namesIn(params.get("alt") ?? "");
    // "Calligraphy Street (书院门步行街)"
    const both = local ? null : /^(.*\p{Script=Latin}.*?)\s*[(（]([^()（）]+)[)）]$/u.exec(title);
    const inName = both && OTHER_LETTER.test(both[2]!) && !OTHER_LETTER.test(both[1]!) ? both : null;
    found.set(ref, {
      ref,
      page,
      kind,
      name: inName?.[1] ?? title,
      localName: local ?? inName?.[2]?.trim() ?? null,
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
