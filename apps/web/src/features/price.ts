import { convertMoney, destinationAt, legOptionDestination } from "@travelog/domain/rules";
import { useParams } from "@tanstack/react-router";
import { useRates } from "../data/settings.ts";
import { useOverview, type Overview } from "../data/trip.ts";
import type { Placed } from "./nearness.ts";
import { currencyDigits, formatMoney } from "./route/format.ts";
import { destinationOf, stopOn } from "./TripFrame.tsx";

// Prices as they are shown: in the currency they were given in, with about how much that is in the
// currency of the Trip's totals beside it, by the last known rate.

/** "≈ €165": whole units from 10 on, as the rate is only the last known one. */
export function aboutText(
  amount: number,
  from: string,
  to: string,
  perEuro: Readonly<Record<string, number>>,
): string | null {
  if (from === to || amount === 0) return null;
  const minor = convertMoney(amount, from, to, (currency) => perEuro[currency]);
  if (minor === null) return null;
  const unit = 10 ** currencyDigits(to);
  const rounded = minor >= 10 * unit ? Math.round(minor / unit) * unit : Math.round(minor);
  return rounded > 0 ? `≈\u00a0${formatMoney(rounded, to)}` : null;
}

/** Says about how much a price is in the totals' currency of the Trip the page is about. */
export function useAbout(): (amount: number | null | undefined, currency: string | null) => string | null {
  const { tripId } = useParams({ strict: false });
  const to = useOverview(tripId ?? "", !!tripId).data?.trip.totalsCurrency;
  const perEuro = useRates();
  return (amount, currency) =>
    amount != null && currency && to && perEuro ? aboutText(amount, currency, to, perEuro) : null;
}

/** The currency a new price of a Leg Option gets: that of where its ride starts. */
export function legOptionCurrency(
  overview: Overview,
  legId: string,
  option: { fromStopoverId: string | null },
): string {
  const leg = overview.legs.find((l) => l.id === legId);
  const from = overview.stops.find((s) => s.id === leg?.fromStopId)?.destinationId ?? null;
  const at = legOptionDestination(option, from, leg?.stopovers ?? [], overview.destinations);
  return (at ?? overview.trip).currency;
}

/** The currency a new price of a Visit gets: that of its place, else of the Stop the day ends at. */
export function visitCurrency(overview: Overview, date: string, place: Placed): string {
  const stop = stopOn(overview, date);
  const at =
    destinationAt(place, overview.destinations) ?? (stop && destinationOf(overview, stop.destinationId));
  return (at ?? overview.trip).currency;
}
