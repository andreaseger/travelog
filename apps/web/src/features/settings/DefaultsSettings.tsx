import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Icon, ListRow, separated } from "../../components/index.ts";
import { defaultsQuery, setsAnything, useSetDefaults } from "../../data/settings.ts";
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
  const different = trips.filter((trip) => setsAnything(trip.own));
  return (
    <>
      {!canEdit && (
        <p className={`${styles.text} ${styles.muted}`}>
          You are here as a Co-editor, so you can see these but not change them.
        </p>
      )}
      <div className={styles.settings}>
        <ReachSetting {...props} />
        <CurrencySetting setting="currency" {...props} />
        <CurrencySetting setting="totalsCurrency" {...props} />
        <LocalNamesSetting {...props} />
        <DayStartSetting {...props} />
        <HomeSetting {...props} />
      </div>
      <Section title="Trips with their own values" as="h3">
        {different.length === 0 ? (
          <p className={`${styles.text} ${styles.muted}`}>None: every Trip uses these.</p>
        ) : (
          <ul className={styles.list}>
            {different.map((trip) => (
              <li key={trip.id}>
                <ListRow
                  media={<Icon name="luggage" size={24} />}
                  title={
                    <Link to="/trips/$tripId/settings" params={{ tripId: trip.id }} className={styles.link}>
                      {trip.name}
                    </Link>
                  }
                  meta={separated(ownText(trip.own))}
                />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
