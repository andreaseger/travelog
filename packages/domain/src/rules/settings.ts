import type { HopMode } from "../schema/trip.ts";
import { DEFAULT_REACH_KM, isWithinReach, kmBetween, type Located } from "./nearness.ts";

// Settings that inherit: all Trips → Trip → Stop. Each level stores only what it does differently,
// and one rule says which value counts and where it comes from. Server and web both use it.

export type Home = { name: string; timeZone: string };

export type SettingValues = {
  /** How far from a Stop its nearby Ideas reach, in a straight line. */
  reachKm: number;
  /** Filled in when a price is added. */
  currency: string;
  /** What sums are converted to. */
  totalsCurrency: string;
  /** The languages (BCP 47) whose local names are shown next to a place's name. */
  localNames: string[];
  /** "HH:MM"; a single day can still start at another time. */
  dayStart: string;
  /** Where Trips start and end. */
  home: Home;
  /** How to get around: the mode of Hops that have none of their own (`suggestedHopMode`). */
  travelMode: HopMode;
};
export type SettingKey = keyof SettingValues;

/** What one level sets itself; null (or left out) is inherited. */
export type OwnSettings = { [K in SettingKey]?: SettingValues[K] | null };

export const SETTING_LEVELS = ["allTrips", "trip", "stop"] as const;
export type SettingLevel = (typeof SETTING_LEVELS)[number];

/** The levels a value is looked up on, up to the one asked about. A Stop's are its Destination's. */
export type SettingLevels = { allTrips: OwnSettings; trip?: OwnSettings; stop?: OwnSettings };

/** What applies until someone sets anything. */
export const BUILT_IN_SETTINGS: SettingValues = {
  reachKm: DEFAULT_REACH_KM,
  currency: "EUR",
  totalsCurrency: "EUR",
  localNames: [],
  dayStart: "09:00",
  home: { name: "Vienna", timeZone: "Europe/Vienna" },
  travelMode: "transit",
};

/** The settings a Stop can have of its own; the others stop at the Trip. */
export const STOP_SETTINGS = ["reachKm", "currency", "travelMode"] as const satisfies SettingKey[];

export type ResolvedSetting<T> = {
  value: T;
  /** The level the value comes from; what nobody set counts as from all Trips. */
  from: SettingLevel;
  /**
   * Whether the level asked about differs from what it would inherit. A stored value that is the same
   * doesn't count, but it stays stored: it holds when the level above changes.
   */
  own: boolean;
  /** What it would be without that: what "Back to …" goes back to. */
  inherited: T;
  inheritedFrom: SettingLevel;
};

const sameValue: { [K in SettingKey]: (a: SettingValues[K], b: SettingValues[K]) => boolean } = {
  reachKm: Object.is,
  currency: Object.is,
  totalsCurrency: Object.is,
  dayStart: Object.is,
  travelMode: Object.is,
  home: (a, b) => a.name === b.name && a.timeZone === b.timeZone,
  localNames: (a, b) => {
    const [mine, theirs] = [a, b].map((tags) => new Set(tags.map(localNameLanguage)));
    return mine!.size === theirs!.size && [...mine!].every((tag) => theirs!.has(tag));
  },
};

/** The value of a setting at the last of the given levels, and where it comes from. */
export function resolveSetting<K extends SettingKey>(
  key: K,
  levels: SettingLevels,
): ResolvedSetting<SettingValues[K]> {
  const chain = SETTING_LEVELS.filter((level) => levels[level] !== undefined);
  const find = (upTo: number): { value: SettingValues[K]; from: SettingLevel } => {
    for (let i = upTo; i >= 0; i--) {
      const value = levels[chain[i]!]![key];
      if (value !== null && value !== undefined) return { value: value as SettingValues[K], from: chain[i]! };
    }
    return { value: BUILT_IN_SETTINGS[key], from: "allTrips" };
  };
  const last = chain.length - 1;
  const { value, from } = find(last);
  const inherited = find(last - 1);
  const mine = levels[chain[last]!]![key];
  const own = mine !== null && mine !== undefined && !sameValue[key](value, inherited.value);
  return {
    value,
    from: own ? from : inherited.from,
    own,
    inherited: inherited.value,
    inheritedFrom: inherited.from,
  };
}

/** What the last of the given levels does differently from the one above. */
export function ownSettings(levels: SettingLevels): OwnSettings {
  const own: OwnSettings = {};
  const add = <K extends SettingKey>(key: K) => {
    const resolved = resolveSetting(key, levels);
    if (resolved.own) own[key] = resolved.value as OwnSettings[K];
  };
  (Object.keys(BUILT_IN_SETTINGS) as SettingKey[]).forEach(add);
  return own;
}

/** Every setting's value at the last of the given levels. */
export function effectiveSettings(levels: SettingLevels): SettingValues {
  const value = <K extends SettingKey>(key: K) => resolveSetting(key, levels).value;
  return {
    reachKm: value("reachKm"),
    currency: value("currency"),
    totalsCurrency: value("totalsCurrency"),
    localNames: value("localNames"),
    dayStart: value("dayStart"),
    home: value("home"),
    travelMode: value("travelMode"),
  };
}

// Local names

/** What each country writes its local names in, as far as they are not in the Latin alphabet. */
const OTHER_SCRIPTS = [
  "ja",
  "ko",
  "zh-Hans",
  "zh-Hant",
  "th",
  "lo",
  "km",
  "my",
  "mn",
  "ru",
  "uk",
  "be",
  "kk",
  "ky",
  "tg",
  "bg",
  "sr",
  "mk",
  "el",
  "ka",
  "hy",
  "he",
  "ar",
  "fa",
  "ur",
  "bn",
  "ne",
  "si",
  "am",
];
const LATIN = [
  "vi",
  "tr",
  "de",
  "fr",
  "it",
  "es",
  "pt",
  "nl",
  "pl",
  "cs",
  "sk",
  "hu",
  "ro",
  "hr",
  "sl",
  "sq",
  "da",
  "sv",
  "nb",
  "fi",
  "et",
  "lv",
  "lt",
  "is",
  "id",
];
/** The languages local names come in (apps/server/data/cities.json), the common ones first. */
export const LOCAL_NAME_LANGUAGES: readonly string[] = [...OTHER_SCRIPTS, ...LATIN];

/** The tag local names are switched on by: "ja-JP" is "ja", "zh-TW" is "zh-Hant". */
export function localNameLanguage(tag: string): string {
  const [language = "", ...rest] = tag.replaceAll("_", "-").split("-");
  const primary = language.toLowerCase();
  if (primary !== "zh") return primary;
  return rest.some((part) => /^(hant|tw|hk|mo)$/i.test(part)) ? "zh-Hant" : "zh-Hans";
}

/** Whether names in this language can't be read as the Latin alphabet, so showing them is offered. */
export const hasOtherScript = (tag: string) => OTHER_SCRIPTS.includes(localNameLanguage(tag));

/**
 * The local name to show for a place: only when its language is switched on, and not when the place
 * hides it. Without a known language it goes with any that is on. What is meant for a local person
 * to read (Show driver, a copied address) takes the local name itself instead.
 */
export function shownLocalName(
  place: { localName: string | null; localNameHidden?: boolean },
  lang: string | null | undefined,
  shown: readonly string[],
): string | null {
  if (!place.localName || place.localNameHidden || shown.length === 0) return null;
  if (!lang) return place.localName;
  const wanted = localNameLanguage(lang);
  return shown.some((tag) => localNameLanguage(tag) === wanted) ? place.localName : null;
}

// Which Stop's settings a place takes

/** The Destination a place belongs to: the one it is kept with, else the closest one that reaches it. */
export function destinationAt<T extends Located & { id: string; reachKm: number }>(
  at: Located & { destinationId: string | null },
  destinations: readonly T[],
): T | null {
  const kept = destinations.find((d) => d.id === at.destinationId);
  if (kept) return kept;
  const near = destinations
    .filter((d) => isWithinReach(at, d))
    .sort((a, b) => (kmBetween(at, a) ?? Infinity) - (kmBetween(at, b) ?? Infinity));
  return near[0] ?? null;
}

/** What says how to get around on one day: each Destination's travel mode, and the one anywhere else. */
export type TravelModes = {
  destinations: readonly (Located & { id: string; reachKm: number; travelMode: HopMode })[];
  /** Where no Destination reaches: that of the Stop the day ends at, or the Trip's. */
  elsewhere: HopMode;
};

/**
 * The travel mode for a Hop: that of the Destination the place it starts from belongs to. You find
 * a taxi where you are, not where you are going.
 */
export function travelModeFrom(
  from: Located & { destinationId?: string | null },
  modes: TravelModes,
): HopMode {
  const { lat, lng, destinationId = null } = from;
  return destinationAt({ lat, lng, destinationId }, modes.destinations)?.travelMode ?? modes.elsewhere;
}

/**
 * The Destination a Leg Option's price belongs to: that of the Stop the Leg leaves, or for a ride
 * leaving a Stopover the one that reaches it, if any. Null from Home.
 */
export function legOptionDestination<T extends Located & { id: string; reachKm: number }>(
  option: { fromStopoverId: string | null },
  fromDestinationId: string | null,
  stopovers: readonly (Located & { id: string | null })[],
  destinations: readonly T[],
): T | null {
  const stopover = option.fromStopoverId && stopovers.find((s) => s.id === option.fromStopoverId);
  const there = stopover && destinationAt({ ...stopover, destinationId: null }, destinations);
  return there || (destinations.find((d) => d.id === fromDestinationId) ?? null);
}

// The suggestion for a new country

export type SuggestionDestination = {
  id: string;
  name: string;
  countryCode: string | null;
  /** The currency new prices get there. */
  currency: string;
  /** Whether the Destination sets its currency itself. */
  ownCurrency: boolean;
};

export type SettingsSuggestion = {
  countryCode: string;
  /** Local names to switch on, or null when they are on (or there are none to show). */
  language: string | null;
  /** The country's currency, or null when prices there already get it (or another one was picked). */
  currency: string | null;
  /** The Destinations in that country with a Stop, in route order. */
  destinations: { id: string; name: string }[];
  /** Every Stop is in that country, so the currency goes on the Trip. */
  wholeTrip: boolean;
};

/**
 * What to offer for the first country on the route that has local names or a currency the Trip isn't
 * set to: "Show Japanese names and use Japanese yen in Osaka?" Never for a country it was turned
 * down for.
 */
export function suggestSettings(input: {
  /** The Destinations of the Stops, in route order. */
  destinations: readonly SuggestionDestination[];
  localNames: readonly string[];
  dismissed: readonly string[];
  languageOf: (countryCode: string) => string | null;
  currencyOf: (countryCode: string) => string | null;
}): SettingsSuggestion | null {
  const stops = [...new Map(input.destinations.map((d) => [d.id, d])).values()];
  const on = new Set(input.localNames.map(localNameLanguage));
  for (const countryCode of new Set(stops.map((d) => d.countryCode))) {
    if (!countryCode || input.dismissed.includes(countryCode)) continue;
    const there = stops.filter((d) => d.countryCode === countryCode);
    const spoken = input.languageOf(countryCode);
    const language =
      spoken && hasOtherScript(spoken) && !on.has(localNameLanguage(spoken))
        ? localNameLanguage(spoken)
        : null;
    const local = input.currencyOf(countryCode);
    const unset = there.filter((d) => !d.ownCurrency && d.currency !== local);
    const currency = local && unset.length > 0 ? local : null;
    if (!language && !currency) continue;
    return {
      countryCode,
      language,
      currency,
      destinations: (currency ? unset : there).map(({ id, name }) => ({ id, name })),
      wholeTrip: there.length === stops.length,
    };
  }
  return null;
}
