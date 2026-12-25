import { schema } from "@travelog/domain/db";
import {
  currencyOfCountry,
  destinationAt,
  effectiveSettings,
  languageAt,
  localNameLanguage,
  type Located,
  type OwnSettings,
  resolveSetting,
  type STOP_SETTINGS,
  type SettingLevels,
  type SettingValues,
  shownLocalName,
  suggestSettings,
} from "@travelog/domain/rules";
import { and, eq, isNull, lte } from "drizzle-orm";
import type { Config } from "../config.ts";
import { type Ctx, DomainError, patchRow, type Q } from "./core.ts";
import type { DefaultsPatch, In, SuggestionAnswer } from "./inputs.ts";
import { cityAt, countryLanguage } from "./nearness.ts";
import { loadRoute, type Route, tripRow } from "./trips.ts";

// The settings that inherit, between the database and the rule (packages/domain rules/settings.ts):
// all Trips (one row in `trip_defaults`) → Trip → Destination, null meaning inherited.

type Columns = Pick<
  typeof schema.trip.$inferSelect,
  | "homeName"
  | "homeTimeZone"
  | "dayStart"
  | "currency"
  | "totalsCurrency"
  | "localNames"
  | "reachKm"
  | "travelMode"
>;
type DestinationColumns = Pick<typeof schema.destination.$inferSelect, (typeof STOP_SETTINGS)[number]>;

/** What a row of settings sets itself. */
export function ownOfTrip(row: Columns): OwnSettings {
  return {
    reachKm: row.reachKm,
    currency: row.currency,
    totalsCurrency: row.totalsCurrency,
    localNames: row.localNames,
    dayStart: row.dayStart,
    travelMode: row.travelMode,
    home:
      row.homeName !== null && row.homeTimeZone !== null
        ? { name: row.homeName, timeZone: row.homeTimeZone }
        : null,
  };
}

export const ownOfDestination = (row: DestinationColumns) => ({
  reachKm: row.reachKm,
  currency: row.currency,
  travelMode: row.travelMode,
});

const ALL = "all";
const defaultsRow = (q: Q) =>
  q.select().from(schema.tripDefaults).where(eq(schema.tripDefaults.id, ALL)).get();

/** What was set for all Trips. */
export function allTripsSettings(q: Q): OwnSettings {
  const row = defaultsRow(q);
  return row ? ownOfTrip(row) : {};
}

const columnsOf = ({ home, ...values }: SettingValues) => ({
  ...values,
  homeName: home.name,
  homeTimeZone: home.timeZone,
});

export function withTripSettings<T extends Columns>(row: T, allTrips: OwnSettings) {
  return { ...row, ...columnsOf(effectiveSettings({ allTrips, trip: ownOfTrip(row) })) };
}

export function withDestinationSettings<T extends DestinationColumns>(
  row: T,
  levels: Pick<SettingLevels, "allTrips" | "trip">,
) {
  const stop = ownOfDestination(row);
  return {
    ...row,
    reachKm: resolveSetting("reachKm", { ...levels, stop }).value,
    currency: resolveSetting("currency", { ...levels, stop }).value,
    travelMode: resolveSetting("travelMode", { ...levels, stop }).value,
  };
}

/**
 * Home's name and time zone belong together: with only one of them given, the other is the one that
 * applied so far; with one set back to null, both are.
 */
export function wholeHome<T extends { homeName?: string | null; homeTimeZone?: string | null }>(
  patch: T,
  levels: () => OwnSettings,
): T {
  const { homeName, homeTimeZone } = patch;
  if (homeName === undefined && homeTimeZone === undefined) return patch;
  if (homeName === null || homeTimeZone === null) return { ...patch, homeName: null, homeTimeZone: null };
  const home = resolveSetting("home", { allTrips: levels() }).value;
  return { ...patch, homeName: homeName ?? home.name, homeTimeZone: homeTimeZone ?? home.timeZone };
}

/** The local names a Trip shows, for what leaves the app: the Share link and the KML export. */
export function shownNames(route: Pick<Route, "trip" | "destinations">) {
  const { localNames } = route.trip;
  return {
    destination: (d: Route["destinations"][number]) => shownLocalName(d, d.lang, localNames),
    idea: (
      idea: Located & { localName: string | null; localNameHidden: boolean; destinationId: string | null },
    ) =>
      idea.localName && localNames.length > 0
        ? shownLocalName(idea, languageAt({ ...idea, city: cityAt(idea) }, route.destinations), localNames)
        : null,
  };
}

// The currency of a new price

/** What a price written without a currency is in: that of the Destination it belongs to, or the Trip's. */
export function currencyFor(q: Q, tripId: string, destinationId: string | null | undefined) {
  const { trip, destinations } = loadRoute(q, tripId);
  return destinations.find((d) => d.id === destinationId)?.currency ?? trip.currency;
}

/** The Destination a Visit's price belongs to: that of its place, else of the Stop the day ends at. */
export function visitDestination(
  route: Pick<Route, "destinations" | "stops">,
  date: string,
  idea: (Located & { destinationId: string | null }) | null,
) {
  const there = idea && destinationAt(idea, route.destinations);
  if (there) return there.id;
  return route.stops.findLast((s) => s.arriveDate <= date && date <= s.departDate)?.destinationId ?? null;
}

type Priced = { price?: number | null; currency?: string | null };

/**
 * Every price is stored with its currency, so it stays what it is when a setting changes. One sent
 * without gets the currency it had, or for a new price the one that applies.
 */
export function withCurrency<T extends Priced>(patch: T, before: Priced | null, fallback: () => string): T {
  const price = patch.price === undefined ? before?.price : patch.price;
  const currency = patch.currency === undefined ? before?.currency : patch.currency;
  return price == null || currency ? patch : { ...patch, currency: before?.currency ?? fallback() };
}

// The defaults for all Trips

/**
 * Defaults belong to everyone on this server: only those who may sign in by ALLOWED_EMAILS (anyone
 * while it is empty) change them, not a Co-editor who is here for one Trip.
 */
export function mayEditDefaults(ctx: Ctx, config: Pick<Config, "ALLOWED_EMAILS">) {
  if (ctx.principal.kind !== "user") return false;
  if (config.ALLOWED_EMAILS.length === 0) return true;
  const row = ctx.db
    .select({ email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, ctx.principal.userId))
    .get();
  return !!row && config.ALLOWED_EMAILS.includes(row.email.trim().toLowerCase());
}

/** What is set for all Trips, and which of your Trips and their Stops have values of their own. */
export function getDefaults(ctx: Ctx, config: Pick<Config, "ALLOWED_EMAILS">) {
  const trips = ctx.db
    .select({ trip: schema.trip })
    .from(schema.trip)
    .innerJoin(schema.tripMember, eq(schema.tripMember.tripId, schema.trip.id))
    .where(eq(schema.tripMember.userId, ctx.principal.userId))
    .orderBy(schema.trip.startDate)
    .all();
  return {
    own: allTripsSettings(ctx.db),
    canEdit: mayEditDefaults(ctx, config),
    trips: trips.map(({ trip }) => ({ id: trip.id, name: trip.name, own: ownOfTrip(trip) })),
  };
}

export function updateDefaults(
  ctx: Ctx,
  config: Pick<Config, "ALLOWED_EMAILS">,
  input: In<typeof DefaultsPatch>,
) {
  if (!mayEditDefaults(ctx, config))
    throw new DomainError("forbidden", "Only people of this server can change the defaults for all Trips");
  ctx.db.transaction((tx) => {
    const before = resolveSetting("home", { allTrips: allTripsSettings(tx) }).value;
    const patch = wholeHome(input, () => allTripsSettings(tx));
    if (Object.values(patch).every((value) => value === undefined)) return;
    tx.insert(schema.tripDefaults)
      .values({ id: ALL, ...patch })
      .onConflictDoUpdate({ target: schema.tripDefaults.id, set: patch })
      .run();
    const after = resolveSetting("home", { allTrips: allTripsSettings(tx) }).value;
    if (after.name !== before.name || after.timeZone !== before.timeZone)
      keepHomeOfPastTrips(tx, ctx, before);
  });
  return getDefaults(ctx, config);
}

/** Trips that have started left from where Home was: they keep it when the default moves. */
function keepHomeOfPastTrips(q: Q, ctx: Ctx, home: { name: string; timeZone: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const started = q
    .select()
    .from(schema.trip)
    .where(and(isNull(schema.trip.homeName), lte(schema.trip.startDate, today)))
    .all();
  for (const trip of started)
    patchRow(q, ctx, trip.id, "trip", schema.trip, trip, {
      homeName: home.name,
      homeTimeZone: home.timeZone,
    });
}

// The suggestion for a country new to the Trip

/** What to offer (`suggestSettings`); nothing for a Trip that is over. */
export function tripSuggestion(route: Pick<Route, "trip" | "stops" | "destinations">) {
  const { trip, stops, destinations } = route;
  if (trip.endDate < new Date().toISOString().slice(0, 10)) return null;
  return suggestSettings({
    destinations: stops.map((stop) => {
      const d = destinations.find((x) => x.id === stop.destinationId)!;
      return { ...d, ownCurrency: d.own.currency !== null };
    }),
    localNames: trip.localNames,
    dismissed: trip.dismissedCountries,
    languageOf: countryLanguage,
    currencyOf: currencyOfCountry,
  });
}

/** Accepts or turns down what is offered for a country; does nothing once it isn't offered any more. */
export function answerSuggestion(ctx: Ctx, tripId: string, input: In<typeof SuggestionAnswer>) {
  ctx.db.transaction((tx) => {
    const row = tripRow(tx, tripId);
    if (!input.accept) return dismissCountries(tx, ctx, tripId, [input.countryCode]);
    const route = loadRoute(tx, tripId);
    const offer = tripSuggestion(route);
    if (offer?.countryCode !== input.countryCode) return;
    patchRow(tx, ctx, tripId, "trip", schema.trip, row, {
      ...(offer.language && { localNames: [...route.trip.localNames, offer.language] }),
      ...(offer.currency && offer.wholeTrip && { currency: offer.currency }),
    });
    if (!offer.currency || offer.wholeTrip) return;
    for (const { id } of offer.destinations) {
      const destination = tx.select().from(schema.destination).where(eq(schema.destination.id, id)).get()!;
      patchRow(tx, ctx, tripId, "destination", schema.destination, destination, { currency: offer.currency });
    }
  });
}

/** Turned down, or switched off again by hand: these countries are not offered any more. */
export function dismissCountries(q: Q, ctx: Ctx, tripId: string, countries: readonly string[]) {
  const row = tripRow(q, tripId);
  const added = countries.filter((c) => !row.dismissedCountries.includes(c));
  if (added.length > 0)
    patchRow(q, ctx, tripId, "trip", schema.trip, row, {
      dismissedCountries: [...new Set([...row.dismissedCountries, ...added])],
    });
}

/** The countries of the Trip whose names were on before a change to its settings, and are off after it. */
export function countriesSwitchedOff(route: Pick<Route, "destinations">, before: string[], after: string[]) {
  const off = new Set(before.map(localNameLanguage));
  for (const tag of after) off.delete(localNameLanguage(tag));
  return route.destinations.flatMap(({ countryCode }) => {
    const language = countryCode && countryLanguage(countryCode);
    return language && off.has(localNameLanguage(language)) ? [countryCode] : [];
  });
}
