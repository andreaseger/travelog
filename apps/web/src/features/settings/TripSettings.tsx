import { currencyOfCountry } from "@travelog/domain/rules";
import { Link } from "@tanstack/react-router";
import { Icon, ListRow, separated } from "../../components/index.ts";
import { setsAnything, useSetTripSettings } from "../../data/settings.ts";
import type { Overview } from "../../data/trip.ts";
import { stopAt } from "../stop/logic.ts";
import { stopLink } from "../stop/links.ts";
import { todayIso } from "../TripFrame.tsx";
import { Section } from "./Section.tsx";
import {
  CurrencySetting,
  DayStartSetting,
  HomeSetting,
  LocalNamesSetting,
  ReachSetting,
} from "./SettingFields.tsx";
import { ownText } from "./settingText.ts";
import styles from "./Settings.module.css";

/** The currencies of the Trip's countries, in the order of its Destinations. */
export const tripCurrencies = (overview: Overview) => [
  ...new Set(
    overview.destinations.flatMap(({ countryCode }) => (countryCode && currencyOfCountry(countryCode)) || []),
  ),
];

/** What this Trip does differently from all Trips, and which Stops differ from the Trip. */
export function TripSettings({ tripId, overview }: { tripId: string; overview: Overview }) {
  const set = useSetTripSettings(tripId);
  const props = { levels: overview.settings, onSet: set.mutate };
  const suggested = tripCurrencies(overview);
  const today = todayIso(overview);
  const different = overview.destinations.filter((d) => setsAnything(d.own));
  return (
    <>
      <Section title="Settings of this Trip">
        <p className={styles.text}>
          Change only what is different for this Trip. The rest follows the{" "}
          <Link to="/settings" hash="defaults" className={styles.link}>
            Defaults for all Trips
          </Link>
          .
        </p>
        <div className={styles.settings}>
          <HomeSetting {...props} />
          <DayStartSetting {...props} />
          <CurrencySetting setting="currency" suggested={suggested} {...props} />
          <CurrencySetting setting="totalsCurrency" suggested={suggested} {...props} />
          <LocalNamesSetting spoken={overview.destinations.flatMap((d) => d.lang ?? [])} {...props} />
          <ReachSetting {...props} />
        </div>
      </Section>
      <Section title="Stops with their own values">
        {different.length === 0 ? (
          <p className={`${styles.text} ${styles.muted}`}>
            None. A Stop's distance and currency are changed in its Stop view.
          </p>
        ) : (
          <ul className={styles.list}>
            {different.map((d) => {
              const stop = stopAt(overview.stops, d.id, today);
              return (
                <li key={d.id}>
                  <ListRow
                    media={<Icon name="location_city" size={24} />}
                    title={
                      stop ? (
                        <Link {...stopLink(tripId, overview, stop.id, null)} className={styles.link}>
                          {d.name}
                        </Link>
                      ) : (
                        d.name
                      )
                    }
                    meta={separated(ownText(d.own))}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
