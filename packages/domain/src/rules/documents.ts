import type { DocumentOwner } from "../schema/index.ts";
import { fold } from "./text.ts";

// Where a document from Paperless probably belongs (ADR 0008): its title and text against what the
// Trip knows about a Stay, a Leg Option or an Idea. It only ever suggests.

/** What a document could belong to, with everything that would stand on its paper. */
export type DocumentCandidate = {
  ownerType: DocumentOwner;
  ownerId: string;
  bookingRefs: (string | null)[];
  /** Its own name first; also a local name, or a flight's number. */
  names: (string | null)[];
  cities: (string | null)[];
  /** Check-in and check-out, departures, Visits: "YYYY-MM-DD". */
  dates: string[];
  /** Of two that fit alike the one to take, such as the chosen Leg Option of a Leg. */
  preferred?: boolean;
};

/** The strongest thing that speaks for it, to show as the reason. */
export type DocumentReason = { kind: "bookingRef" | "name" | "date"; value: string };

export type DocumentMatch = {
  ownerType: DocumentOwner;
  ownerId: string;
  score: number;
  reason: DocumentReason;
};

const REF = 100;
const NAME = 40;
const DATE = 15;
const CITY = 10;
/** Below it nothing is suggested: a city or a single date alone say too little. */
const ENOUGH = 25;

/** Words that stand on many papers and so say nothing as a name. */
const COMMON = new Set(
  "hotel hostel apartment ticket museum temple castle palace garden market station airport train flight ferry dinner lunch breakfast shopping beach tower".split(
    " ",
  ),
);

/** A booking reference worth looking for: not so short, or so plain, that it stands on any paper. */
export function usableRef(ref: string | null): string | null {
  const bare = (ref ?? "").replace(/[^\p{L}\p{N}]+/gu, "");
  if (/^\d+$/.test(bare)) return bare.length >= 6 && !/^(19|20)\d{6}$/.test(bare) ? bare : null;
  if (/\d/.test(bare)) return bare.length >= 5 ? bare : null;
  return bare.length >= 6 ? bare : null;
}

/** The reference as it stands in the text, however it is broken up there: "DEMO 3307" for "DEMO-3307". */
function findRef(ref: string | null, text: string): boolean {
  const bare = usableRef(ref);
  if (!bare) return false;
  const letters = Array.from(bare).join("[\\s\\-–./]{0,3}");
  // Without a digit it could be a word, so it has to stand there in capitals, as airlines print it.
  const [pattern, flags] = /\d/.test(bare) ? [letters, "iu"] : [letters.toUpperCase(), "u"];
  return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, flags).test(text);
}

const MONTHS = [
  ["january", "jan", "januar", "janvier", "enero", "gennaio"],
  ["february", "feb", "februar", "fevrier", "febrero", "febbraio"],
  ["march", "mar", "marz", "maerz", "mars", "marzo"],
  ["april", "apr", "avril", "abril", "aprile"],
  ["may", "mai", "mayo", "maggio"],
  ["june", "jun", "juni", "juin", "junio", "giugno"],
  ["july", "jul", "juli", "juillet", "julio", "luglio"],
  ["august", "aug", "aout", "agosto"],
  ["september", "sep", "sept", "septembre", "septiembre", "settembre"],
  ["october", "oct", "oktober", "okt", "octobre", "octubre", "ottobre"],
  ["november", "nov", "novembre", "noviembre"],
  ["december", "dec", "dezember", "dez", "decembre", "diciembre", "dicembre"],
];

/** The ways a date is written, as they look once folded: "12 march 2027", "12 03 2027", "march 12 2027". */
function waysToWrite(date: string): string[] {
  const [year, month, day] = date.split("-") as [string, string, string];
  const [m, d] = [Number(month), Number(day)];
  const days = [day, String(d)];
  const months = [month, String(m)];
  const ordinal = `${d}${d % 100 > 10 && d % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][d % 10] ?? "th")}`;
  const numbers = [
    ...months.flatMap((mm) => days.map((dd) => `${year} ${mm} ${dd}`)),
    // Day or month first can't be told apart, so either counts.
    ...months.flatMap((mm) => days.flatMap((dd) => [`${dd} ${mm} ${year}`, `${mm} ${dd} ${year}`])),
    `${year}${month}${day}`,
  ];
  const words = MONTHS[m - 1]!.flatMap((name) =>
    [...days, ordinal].flatMap((dd) => [`${dd} ${name} ${year}`, `${name} ${dd} ${year}`]),
  );
  return [...numbers, ...words];
}

function hasDate(date: string, padded: string): boolean {
  if (waysToWrite(date).some((way) => padded.includes(` ${way} `))) return true;
  const [year, month, day] = date.split("-").map(Number);
  // Japanese, Chinese and Korean, with or without spaces between.
  return new RegExp(`${year} ?[年년] ?0?${month} ?[月월] ?0?${day} ?[日일]`).test(padded);
}

/** Whether a name says enough on its own: "Kiosk" or "Museum" could be anywhere. */
function telling(name: string): boolean {
  if (/[^\p{Script=Latin}\p{N} ]/u.test(name)) return name.replaceAll(" ", "").length >= 3;
  return name.length >= 6 && !COMMON.has(name);
}

/** How well a document fits one candidate; null when nothing speaks for it. */
export function matchDocument(
  document: { title: string; text: string },
  candidate: DocumentCandidate,
): DocumentMatch | null {
  const raw = `${document.title}\n${document.text}`;
  // `fold` takes 년 apart, so the text is put together again.
  const padded = ` ${fold(raw).normalize("NFC")} `;
  const has = (words: string) => {
    const wanted = fold(words).normalize("NFC");
    if (!wanted) return false;
    // Scripts without spaces have no word ends to look for.
    return /[^\p{Script=Latin}\p{N} ]/u.test(wanted)
      ? padded.includes(wanted)
      : padded.includes(` ${wanted} `);
  };
  const ref = candidate.bookingRefs.find((r) => findRef(r, raw));
  const cities = candidate.cities.filter((c) => c !== null);
  const isCity = (name: string) => cities.some((c) => fold(c) === fold(name));
  const name = candidate.names.find((n) => n && telling(fold(n)) && !isCity(n) && has(n));
  const dates = [...new Set(candidate.dates)].filter((date) => hasDate(date, padded));
  const score =
    (ref ? REF : 0) +
    (name ? NAME : 0) +
    Math.min(2, dates.length) * DATE +
    (cities.some((c) => has(c)) ? CITY : 0) +
    (candidate.preferred ? 1 : 0);
  if (score < ENOUGH || !(ref || name || dates[0])) return null;
  const reason: DocumentReason = ref
    ? { kind: "bookingRef", value: ref }
    : name
      ? { kind: "name", value: name }
      : { kind: "date", value: dates[0]! };
  return { ownerType: candidate.ownerType, ownerId: candidate.ownerId, score, reason };
}

/** The candidate a document fits best, or null when none is clearly ahead of the others. */
export function bestMatch(
  document: { title: string; text: string },
  candidates: readonly DocumentCandidate[],
): DocumentMatch | null {
  const [first, second] = candidates
    .map((c) => matchDocument(document, c))
    .filter((m) => m !== null)
    .sort((a, b) => b.score - a.score);
  return first && first.score > (second?.score ?? 0) ? first : null;
}
