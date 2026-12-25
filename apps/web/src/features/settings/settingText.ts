import {
  CITY_KM,
  LOCAL_NAME_LANGUAGES,
  localNameLanguage,
  type OwnSettings,
  type SettingKey,
  type SettingValues,
  type SettingsSuggestion,
} from "@travelog/domain/rules";
import type { HopMode } from "@travelog/domain/schema";
import { formatLongDate } from "../route/format.ts";

// The settings that inherit, in words.

export const settingLabel: Record<SettingKey, string> = {
  home: "Home",
  dayStart: "Days start at",
  currency: "New prices in",
  totalsCurrency: "Totals in",
  localNames: "Local names",
  reachKm: "Day trip distance",
  travelMode: "Travel mode",
};

/** The modes of a Hop, in the order they are offered. */
export const hopModeText: Record<HopMode, string> = {
  walk: "Walk",
  transit: "Transit",
  taxi: "Taxi",
  car: "Car",
};

const languages = new Intl.DisplayNames("en", { type: "language" });
/** "Japanese", "Simplified Chinese". */
export const languageName = (tag: string) => languages.of(tag) ?? tag;

/** "Japanese yen (JPY)", or the code alone when it has no name. */
export function currencyName(code: string): string {
  const name = currencyWords(code);
  return name === code ? code : `${name[0]!.toUpperCase()}${name.slice(1)} (${code})`;
}

/** "Japanese yen", "US dollar"; `amount` 2 gives the plural. */
export function currencyWords(code: string, amount = 1): string {
  const format = new Intl.NumberFormat("en", {
    style: "currency",
    currency: code,
    currencyDisplay: "name",
    maximumFractionDigits: 0,
  });
  return format.formatToParts(amount).find((part) => part.type === "currency")?.value ?? code;
}

const listFormat = new Intl.ListFormat("en", { type: "conjunction" });
/** "Osaka, Kyoto and Tokyo", in British style. */
export const listText = (items: readonly string[]) => listFormat.format(items).replace(/, and /, " and ");

/** The languages in their usual order, each once. */
export function sortLanguages(tags: readonly string[]): string[] {
  const place = (tag: string) => {
    const i = LOCAL_NAME_LANGUAGES.indexOf(tag);
    return i < 0 ? Infinity : i;
  };
  return [...new Set(tags.map(localNameLanguage))].sort((a, b) => place(a) - place(b) || a.localeCompare(b));
}

const texts: { [K in SettingKey]: (value: SettingValues[K]) => string } = {
  home: (home) => home.name,
  dayStart: (time) => time,
  currency: (code) => code,
  totalsCurrency: (code) => code,
  localNames: (tags) => (tags.length ? listText(sortLanguages(tags).map(languageName)) : "none"),
  reachKm: (km) => (km <= CITY_KM ? "city only" : `${km} km`),
  travelMode: (mode) => hopModeText[mode].toLowerCase(),
};

/** A value in a few words: "130 km", "JPY", "Korean and Japanese". */
export const settingText = <K extends SettingKey>(key: K, value: SettingValues[K]) => texts[key](value);

/** What a level sets itself (`ownSettings`), in words: ["day trip distance 200 km", "new prices in JPY"]. */
export function ownText(own: OwnSettings): string[] {
  const text = <K extends SettingKey>(key: K) => {
    const value = own[key];
    if (value === null || value === undefined) return [];
    const label = key === "home" ? "Home" : settingLabel[key].toLowerCase();
    return [`${label} ${settingText(key, value)}`];
  };
  return (Object.keys(settingLabel) as SettingKey[]).flatMap((key) => text(key));
}

/** "Show Japanese names and use Japanese yen in Osaka?" */
export function suggestionText(s: SettingsSuggestion, tripName: string): string {
  const places = listText(s.destinations.map((d) => d.name));
  const parts = [
    s.language && `show ${languageName(s.language)} names`,
    s.currency && `use ${currencyWords(s.currency, 2)}`,
  ].filter((part) => !!part) as string[];
  const text = parts.join(" and ");
  return `${text[0]!.toUpperCase()}${text.slice(1)} in ${s.wholeTrip || !s.currency ? tripName : places}?`;
}

/** An ISO time as the day it was here: "21 Apr 2027". */
export function dayOf(iso: string) {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return formatLongDate(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`);
}
