import { ownSettings } from "@travelog/domain/rules";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ListRow, separated } from "../../components/index.ts";
import { defaultsQuery, useSetDefaults } from "../../data/settings.ts";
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

/** What every Trip on this server uses until it sets its own, and the Trips that do. */
export function DefaultsSettings() {
  const defaults = useQuery(defaultsQuery);
  const set = useSetDefaults();
  if (!defaults.data)
    return defaults.isError ? (
      <p className={styles.error}>Couldn't load the defaults: {defaults.error.message}</p>
    ) : null;
  const { own, canEdit, trips } = defaults.data;
  const props = { levels: { allTrips: own }, onSet: set.mutate, readOnly: !canEdit };
  const different = trips
    .map((trip) => ({ ...trip, texts: ownText(ownSettings({ allTrips: own, trip: trip.own })) }))
    .filter((trip) => trip.texts.length > 0);
  return (
    <>
      {!canEdit && (
        <p className={styles.muted}>You are here as a Co-editor, so you can see these but not change them.</p>
      )}
      <div className={styles.settings}>
        <HomeSetting {...props} />
        <DayStartSetting {...props} />
        <ReachSetting {...props} />
        <CurrencySetting setting="currency" {...props} />
        <CurrencySetting setting="totalsCurrency" {...props} />
        <TravelModeSetting {...props} />
        <LocalNamesSetting {...props} />
      </div>
      <Part title="Trips with their own values">
        {different.length === 0 ? (
          <p className={styles.muted}>None: every Trip uses these.</p>
        ) : (
          <ul className={styles.list}>
            {different.map((trip) => (
              <li key={trip.id}>
                <ListRow
                  title={
                    <Link to="/trips/$tripId/settings" params={{ tripId: trip.id }} className={styles.link}>
                      {trip.name}
                    </Link>
                  }
                  meta={separated(trip.texts)}
                />
              </li>
            ))}
          </ul>
        )}
      </Part>
    </>
  );
}
