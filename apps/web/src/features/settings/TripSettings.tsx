import { currencyOfCountry, ownSettings } from "@travelog/domain/rules";
import { Link } from "@tanstack/react-router";
import { ListRow, separated } from "../../components/index.ts";
import { useSetTripSettings } from "../../data/settings.ts";
import type { Overview } from "../../data/trip.ts";
import { stopAt } from "../stop/logic.ts";
import { stopLink } from "../stop/links.ts";
import { todayIso } from "../TripFrame.tsx";
import { Part } from "./SettingsLayout.tsx";
import {
  CurrencySetting,
  DayStartSetting,
  HomeSetting,
  LocalNamesSetting,
  ReachSetting,
  TravelModeSetting,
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
  const different = overview.destinations
    .map((d) => ({ ...d, texts: ownText(ownSettings({ ...overview.settings, stop: d.own })) }))
    .filter((d) => d.texts.length > 0);
  return (
    <>
      <div className={styles.settings}>
        <HomeSetting {...props} />
        <DayStartSetting {...props} />
        <ReachSetting {...props} />
        <CurrencySetting setting="currency" suggested={suggested} {...props} />
        <CurrencySetting setting="totalsCurrency" suggested={suggested} {...props} />
        <TravelModeSetting {...props} />
        <LocalNamesSetting spoken={overview.destinations.flatMap((d) => d.lang ?? [])} {...props} />
      </div>
      <Part title="Stops with their own values">
        {different.length === 0 ? (
          <p className={styles.muted}>
            None. A Stop's distance, currency and travel mode are changed in its Stop view.
          </p>
        ) : (
          <ul className={styles.list}>
            {different.map((d) => {
              const stop = stopAt(overview.stops, d.id, today);
              return (
                <li key={d.id}>
                  <ListRow
                    title={
                      stop ? (
                        <Link {...stopLink(tripId, overview, stop.id, null)} className={styles.link}>
                          {d.name}
                        </Link>
                      ) : (
                        d.name
                      )
                    }
                    meta={separated(d.texts)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Part>
    </>
  );
}
