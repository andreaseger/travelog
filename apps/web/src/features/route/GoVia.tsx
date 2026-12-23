import { useNavigate } from "@tanstack/react-router";
import { CITY_KM, fold, isInCity, isOnTheWay, isWithinReach, kmBetween } from "@travelog/domain/rules";
import { useState } from "react";
import { Button } from "../../components/Button.tsx";
import { LabelTab } from "../../components/Chip.tsx";
import { ListRow } from "../../components/Row.tsx";
import { separated } from "../../components/Separated.tsx";
import type { Idea } from "../../data/board.ts";
import type { TripFixes } from "../../data/fixes.ts";
import type { Overview } from "../../data/trip.ts";
import { CityField } from "../CityField.tsx";
import { destinationOfStop, fliesOn, kmText, type Nearness, useNearness } from "../nearness.ts";
import { stopLink } from "../stop/links.ts";
import { formatDate, plural } from "./format.ts";

import { type OverviewLeg, stopoverText } from "./timeline.ts";
import styles from "./Route.module.css";

type Stopover = OverviewLeg["stopovers"][number];

/** A Stopover in its Leg's details: the day there, the way into it, and going direct instead. */
export function StopoverCard({
  tripId,
  overview,
  leg,
  stopover,
  busy,
  onDirect,
}: {
  tripId: string;
  overview: Overview;
  leg: OverviewLeg;
  stopover: Stopover;
  busy: boolean;
  onDirect: () => void;
}) {
  const navigate = useNavigate();
  const names = [...new Set(stopover.visits.map((v) => v.name))];
  const { length } = stopover.visits;
  return (
    <section className={styles.stopoverCard} aria-label={`Stopover ${stopover.name}`}>
      <h3 className={`${styles.cardTitle} ${styles.stopoverHead}`}>{stopover.name}</h3>
      <p className={styles.meta}>
        {separated(["Stopover", formatDate(stopover.date), ...stopoverText(length)])}
      </p>
      {names.length > 0 && <p className={styles.small}>{names.join(", ")}</p>}
      <div className={styles.actions}>
        {leg.fromStopId && (
          <Button
            icon="event"
            aria-label={`Open ${formatDate(stopover.date)}, the day in ${stopover.name}`}
            onClick={() => void navigate(stopLink(tripId, overview, leg.fromStopId!, stopover.date))}
          >
            Open the day
          </Button>
        )}
        <Button
          variant="quiet"
          busy={busy}
          onClick={onDirect}
          aria-label={`Go direct instead of via ${stopover.name}`}
        >
          Go direct instead
        </Button>
      </div>
      {length > 0 && (
        <p className={styles.meta}>
          Going direct takes {length === 1 ? "the Visit" : "the Visits"} off this day.{" "}
          {length === 1 ? "It stays as an Idea" : "They stay as Ideas"} on the map.
        </p>
      )}
    </section>
  );
}

type Offer = { key: string; name: string; lat: number; lng: number; ideas: number; km: number; from: string };

/**
 * The areas a Leg could go via: those with Ideas not planned yet, within reach of either Stop or on
 * the way, the nearest first. Not the cities of the Trip's own Stops, nor where it goes via already.
 */
export function viaOffers(
  overview: Overview,
  leg: OverviewLeg,
  ideas: readonly Idea[],
  areas: Nearness["areas"],
): Offer[] {
  const [from, to] = [leg.fromStopId, leg.toStopId].map((id) => overview.stops.find((s) => s.id === id));
  if (!from || !to) return [];
  const ends = [from, to].map((s) => destinationOfStop(overview, s));
  const cities = overview.stops.map((s) => destinationOfStop(overview, s));
  const offers = new Map<string, Offer>();
  for (const idea of ideas) {
    const area = areas.get(idea.id);
    if (!area || area.lat === null || area.lng === null || idea.visits.length) continue;
    const { key, name, lat, lng, destinationId } = area;
    const at = { lat, lng, destinationId };
    if (cities.some((city) => isInCity(at, city)) || isThere(leg, at)) continue;
    const isNear =
      ends.some((end) => isWithinReach(at, end)) ||
      (!fliesOn(overview, from) && isOnTheWay(at, ends[0]!, ends[1]!));
    if (!isNear) continue;
    const known = offers.get(key);
    if (known) known.ideas++;
    else {
      const [nearest] = ends
        .map((end) => ({ from: end.name, km: kmBetween(at, end) ?? Infinity }))
        .sort((a, b) => a.km - b.km);
      offers.set(key, { key, name, lat, lng, ideas: 1, ...nearest! });
    }
  }
  return [...offers.values()].sort((a, b) => a.km - b.km);
}

const isThere = (leg: OverviewLeg, at: { lat: number; lng: number }) =>
  leg.stopovers.some((s) => (kmBetween(s, at) ?? Infinity) <= CITY_KM);

/** Offers shown before "more places". */
const FEW = 3;

/** "Go via Hiroshima": deciding on a Stopover before anything is planned there. */
export function GoVia({
  tripId,
  overview,
  leg,
  fixes,
  route,
}: {
  tripId: string;
  overview: Overview;
  leg: OverviewLeg;
  fixes: TripFixes;
  /** "Onomichi → Kyoto" */
  route: string;
}) {
  const { ideas, areas } = useNearness(tripId, overview);
  // A Leg that has a Stopover rarely needs another one.
  const [isOpen, setOpen] = useState(leg.stopovers.length === 0);
  const [isAll, setAll] = useState(false);
  const [cleared, setCleared] = useState(0);
  const offers = viaOffers(overview, leg, ideas, areas);
  const shown = isAll ? offers : offers.slice(0, FEW);
  const go = (place: { name: string; lat: number | null; lng: number | null }) => {
    const { name, lat, lng } = place;
    if (lat === null || lng === null) return;
    fixes.goVia(leg.id, { name, lat, lng }, route, !isThere(leg, { lat, lng }), () =>
      setCleared((n) => n + 1),
    );
  };
  /** Every area with Ideas, wherever it is: a long detour is yours to choose. */
  const found = (text: string) => {
    const query = fold(text);
    const all = new Map([...areas.values()].map((area) => [area.key, area]));
    return query
      ? [...all.values()]
          .filter((a) => a.lat !== null && fold(a.name).includes(query))
          .map((a) => ({
            id: a.key,
            name: a.name,
            localName: null,
            lang: null,
            countryCode: null,
            detail: plural(ideas.filter((i) => areas.get(i.id)?.key === a.key).length, "Idea"),
          }))
      : [];
  };

  if (!isOpen)
    return (
      <div className={styles.moreOptions}>
        <Button variant="quiet" icon="add" onClick={() => setOpen(true)}>
          Go via another place
        </Button>
      </div>
    );
  return (
    <section className={styles.section} aria-label="Go via">
      <LabelTab as="h3">Go via</LabelTab>
      {offers.length === 0 && (
        <p className={`${styles.small} ${styles.muted}`}>
          No Ideas near this Leg. You can search for a place to spend the day on the way.
        </p>
      )}
      {shown.length > 0 && (
        <ul className={styles.offers} aria-label="Places with Ideas near this Leg">
          {shown.map((offer) => (
            <li key={offer.key}>
              <ListRow
                title={offer.name}
                meta={separated([plural(offer.ideas, "Idea"), `${kmText(offer.km)} from ${offer.from}`])}
                trailing={
                  <Button
                    busy={fixes.busy(`via:${offer.name}`)}
                    aria-label={`Go via ${offer.name}`}
                    onClick={() => go(offer)}
                  >
                    Go via
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      )}
      {offers.length > FEW && (
        <div className={styles.moreOptions}>
          <Button variant="quiet" aria-expanded={isAll} onClick={() => setAll(!isAll)}>
            {isAll ? "Show fewer" : `${offers.length - FEW} more`}
          </Button>
        </div>
      )}
      <CityField
        key={cleared}
        label="Another place"
        name="via"
        placeholder="Search for a place"
        known={{
          heading: "With Ideas",
          find: found,
          onPick: (known) => {
            const area = [...areas.values()].find((a) => a.key === known.id);
            if (area) go(area);
          },
        }}
        onPick={(city) => city && go(city)}
      />
    </section>
  );
}
