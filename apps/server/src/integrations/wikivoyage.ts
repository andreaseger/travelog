import { distanceMeters, fold } from "@travelog/domain/rules";
import { fetchJson } from "./http.ts";
import {
  type FoundGuide,
  type Guide,
  type GuideProvider,
  type GuideTitle,
  IntegrationError,
  type LatLng,
} from "./types.ts";
import { guideUrl, listingsIn } from "./wikitext.ts";

// The travel guide Wikivoyage (CC BY-SA 4.0) as a source of suggested Ideas (ADR 0005). Its pages are
// asked for as wikitext, up to 50 at once, so that all districts of a big city are one or two requests.
// It takes about ten quick requests and then says how long to wait, which is waited for here: planning a
// few cities in a row is normal. After a failure it is left alone, twice as long each time.

const API = "https://en.wikivoyage.org/w/api.php";
const GAP_MS = 500;
const TIMEOUT_MS = 20_000;
const FIRST_PAUSE_MS = 20_000;
const LONGEST_PAUSE_MS = 15 * 60_000;
/** "Too many requests": wait as long as it says, unless that is longer than anybody would. */
const WAITS = 3;
const LONGEST_WAIT_MS = 60_000;
/** Its search says "too busy" now and then and answers a moment later. */
const BUSY_WAIT_MS = 2000;
/** A page further away than this is about another place with the same name. */
const SAME_PLACE_KM = 60;
/** How far around a place without a page others are looked for, and how many are offered. */
const AROUND_KM = 40;
const OTHERS = 8;
/** A listing this far from its page's centre has a typing mistake in its coordinates. */
const FAR_KM = 300;
/** Answers a city may be spread over; Tokyo takes two. */
const MOST_ANSWERS = 8;

type WikiPage = {
  title: string;
  ns: number;
  missing?: boolean;
  invalid?: boolean;
  coordinates?: { lat: number; lon: number }[];
  pageprops?: { disambiguation?: string };
  revisions?: { slots: { main: { content?: string } } }[];
  links?: { ns: number; title: string }[];
};
type Answer = {
  error?: { code: string; info: string };
  continue?: Record<string, string>;
  query?: { pages?: WikiPage[] };
};

const locationOf = (page: WikiPage): LatLng | null => {
  const at = page.coordinates?.[0];
  return at ? { lat: at.lat, lng: at.lon } : null;
};
const isGuide = (page: WikiPage) =>
  page.ns === 0 && !page.missing && !page.invalid && page.pageprops?.disambiguation === undefined;

/** "Tokyo/Shinjuku" is about Shinjuku, "Springfield (Illinois)" about Springfield. */
const subject = (title: string) => fold(title.replace(/\s*\(.*\)$/, "").replace(/^.*\//, ""));

/** Whether a page is about the place: its name, or one inside the other ("Dali Old Town", "Gyeongju-si"). */
function isAbout(title: string, name: string) {
  const [page, place] = [` ${subject(title)} `, ` ${fold(name)} `];
  return page.trim() !== "" && (page.includes(place) || place.includes(page));
}

const aboutIt = (pages: readonly GuideTitle[], name: string) =>
  pages.find((page) => isAbout(page.title, name));

/** A title may not have these, and "|" would make it several. */
const titleFrom = (name: string) => name.replace(/[|#<>[\]{}\p{Cc}]+/gu, " ").trim();

export function createWikivoyage(
  userAgent: string,
  fetchFn: typeof fetch = fetch,
  gapMs = GAP_MS,
): GuideProvider {
  let queue: Promise<unknown> = Promise.resolve();
  let failures = 0;
  let pausedUntil = 0;
  const inTurn = <T>(request: () => Promise<T>): Promise<T> => {
    const answer = queue.then(request);
    queue = answer.catch(() => {}).then(() => new Promise((resolve) => setTimeout(resolve, gapMs)));
    return answer;
  };

  async function request(params: Record<string, string>): Promise<Answer> {
    const query = new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params });
    for (let tries = 1; ; tries++) {
      try {
        const answer = await fetchJson<Answer>(fetchFn, "Wikivoyage", `${API}?${query}`, {
          headers: { "user-agent": userAgent },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!answer.error) return answer;
        const { code, info } = answer.error;
        const status = code === "ratelimited" ? 429 : code.includes("busy") ? 503 : undefined;
        const wait = status === 503 ? BUSY_WAIT_MS : undefined;
        throw new IntegrationError(`Wikivoyage: ${code}: ${info}`, 502, status, wait);
      } catch (err) {
        const wait = err instanceof IntegrationError ? err.retryAfterMs : undefined;
        if (wait === undefined || wait > LONGEST_WAIT_MS || tries === WAITS) throw err;
        await Bun.sleep(wait);
      }
    }
  }

  /** One answer. Its failures are told in words for whoever waits for the suggestions. */
  const ask = (params: Record<string, string>): Promise<Answer> =>
    inTurn(async () => {
      if (Date.now() < pausedUntil)
        throw new IntegrationError("Wikivoyage didn't answer a moment ago. Try again in a few minutes.", 503);
      try {
        const answer = await request(params);
        failures = 0;
        return answer;
      } catch (err) {
        console.error((err as Error).message);
        pausedUntil = Date.now() + Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** failures++);
        const status = err instanceof IntegrationError ? err.upstreamStatus : undefined;
        throw new IntegrationError(
          status === 429
            ? "Wikivoyage gets too many requests from here. Try again in a few minutes."
            : "Wikivoyage isn't answering. Try again in a few minutes.",
          502,
          status,
        );
      }
    });

  /** The pages of a query, over as many answers as it takes. */
  async function pagesOf(params: Record<string, string>): Promise<WikiPage[]> {
    const pages = new Map<string, WikiPage>();
    let more: Record<string, string> | undefined = {};
    for (let i = 0; more; i++) {
      if (i === MOST_ANSWERS) throw new IntegrationError("Wikivoyage has too many pages about this place");
      const answer: Answer = await ask({ ...params, ...more });
      // A page can come in parts: its text in one answer, its position in another.
      for (const page of answer.query?.pages ?? [])
        pages.set(page.title, { ...pages.get(page.title), ...page });
      more = answer.continue;
    }
    return [...pages.values()];
  }

  const PLACE = { prop: "coordinates|pageprops", colimit: "500", ppprop: "disambiguation" };
  const TEXT = { prop: "revisions|coordinates|pageprops", colimit: "500", ppprop: "disambiguation" };
  const CONTENT = { rvprop: "content", rvslots: "main" };

  const kmTo = (page: WikiPage, near: LatLng | null) => {
    const at = locationOf(page);
    return at && near ? distanceMeters(at, near) / 1000 : null;
  };
  /** Pages found around a place, the closest first. */
  async function around(near: LatLng, km: number, words = ""): Promise<GuideTitle[]> {
    // Rounded to about a kilometre: Wikivoyage learns no more than the town.
    const at = `${near.lat.toFixed(2)},${near.lng.toFixed(2)}`;
    const answer = await ask({
      generator: "search",
      gsrsearch: `nearcoord:${km}km,${at} ${words}`.trim(),
      gsrlimit: "50",
      ...PLACE,
    });
    return (answer.query?.pages ?? [])
      .filter(isGuide)
      .flatMap((page) => {
        const away = kmTo(page, near);
        return away === null ? [] : [{ title: page.title, km: away }];
      })
      .sort((a, b) => a.km - b.km);
  }

  /** The page `find` came across, which is asked for next. */
  let found: WikiPage | null = null;
  const pageCalled = async (title: string) => {
    const kept = found?.title === title ? found : null;
    found = null;
    return kept ?? (await pagesOf({ titles: title, redirects: "1", ...TEXT, ...CONTENT }))[0];
  };

  return {
    async find(name, near): Promise<FoundGuide> {
      const title = titleFrom(name);
      if (title) {
        const page = await pageCalled(title);
        if (page && isGuide(page) && (kmTo(page, near) ?? 0) <= SAME_PLACE_KM) {
          found = page;
          return { title: page.title, others: [] };
        }
        if (!near) {
          // Several places have this name, and nothing says which one is meant.
          if (page?.pageprops?.disambiguation === undefined) return { title: null, others: [] };
          const [list] = await pagesOf({
            titles: page.title,
            prop: "links",
            plnamespace: "0",
            pllimit: "50",
          });
          const others = (list?.links ?? []).filter((l) => isAbout(l.title, name));
          return { title: null, others: others.slice(0, 20).map((l) => ({ title: l.title, km: null })) };
        }
        // Its search knows names written another way; what lies around may be about more than the name says.
        const words = fold(name);
        const same = words ? await around(near, SAME_PLACE_KM, words) : [];
        const match = same.find((page) => subject(page.title) === words) ?? aboutIt(same, name);
        if (match) return { title: match.title, others: [] };
      }
      const nearby = near ? await around(near, AROUND_KM) : [];
      const match = aboutIt(nearby, name);
      return match ? { title: match.title, others: [] } : { title: null, others: nearby.slice(0, OTHERS) };
    },

    async page(asked): Promise<Guide | null> {
      const main = await pageCalled(titleFrom(asked));
      if (!main || !isGuide(main)) return null;
      const { title } = main;
      const location = locationOf(main);
      const parts = title.includes("/")
        ? []
        : await pagesOf({
            generator: "allpages",
            gapprefix: `${title}/`,
            gapfilterredir: "nonredirects",
            gaplimit: "50",
            ...TEXT,
            ...CONTENT,
          });
      const listings = [main, ...parts.filter(isGuide)].flatMap((page) => {
        const centre = locationOf(page) ?? location;
        return listingsIn(page.title, page.revisions?.[0]?.slots.main.content ?? "").map((listing) =>
          centre && listing.location && distanceMeters(centre, listing.location) > FAR_KM * 1000
            ? { ...listing, location: null }
            : listing,
        );
      });
      return { title, url: guideUrl(title), location, listings };
    },
  };
}
