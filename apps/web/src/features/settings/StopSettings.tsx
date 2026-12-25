import type { OwnSettings } from "@travelog/domain/rules";
import { useState } from "react";
import { Button, DetailSection, Select, TextField } from "../../components/index.ts";
import { useSetLocalName, useSetStopSettings } from "../../data/settings.ts";
import type { Overview } from "../../data/trip.ts";
import { HideLocalName } from "../HideLocalName.tsx";
import { languageOptions } from "../route/forms.tsx";
import { CurrencySetting, TravelModeSetting } from "./SettingFields.tsx";
import { tripCurrencies } from "./TripSettings.tsx";
import styles from "./Settings.module.css";

type Destination = Overview["destinations"][number];

/**
 * What a Stop does differently from its Trip: the currency of new prices, how you get around, and its
 * local name. (Its
 * distance is set where it shows, beside "Near …".) Kept on the Destination, so another Stop in the
 * same city has the same.
 */
export function StopSettings({
  tripId,
  overview,
  destination,
}: {
  tripId: string;
  overview: Overview;
  destination: Destination;
}) {
  const set = useSetStopSettings(tripId);
  const props = {
    levels: { ...overview.settings, stop: destination.own },
    onSet: (own: OwnSettings) => set.mutate({ id: destination.id, own }),
  };
  return (
    <DetailSection title={`Settings in ${destination.name}`}>
      <CurrencySetting setting="currency" suggested={tripCurrencies(overview)} {...props} />
      <TravelModeSetting {...props} />
      <LocalNameForm
        key={`${destination.localName}|${destination.lang}|${destination.localNameHidden}`}
        tripId={tripId}
        destination={destination}
      />
    </DetailSection>
  );
}

function LocalNameForm({ tripId, destination }: { tripId: string; destination: Destination }) {
  const save = useSetLocalName(tripId);
  const [localName, setLocalName] = useState(destination.localName ?? "");
  const [lang, setLang] = useState(destination.lang ?? "");
  const [hidden, setHidden] = useState(destination.localNameHidden);
  const name = { localName: localName.trim() || null, lang: lang || null, localNameHidden: hidden };
  const changed =
    name.localName !== destination.localName ||
    name.lang !== destination.lang ||
    hidden !== destination.localNameHidden;
  return (
    <form
      className={styles.form}
      aria-label={`Local name of ${destination.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save.mutate({ id: destination.id, name });
      }}
    >
      <div className={styles.fieldRow}>
        <TextField
          label="Local name"
          autoComplete="off"
          lang={lang || undefined}
          value={localName}
          onChange={(event) => setLocalName(event.target.value)}
        />
        <Select label="Script" value={lang} onChange={(event) => setLang(event.target.value)}>
          {languageOptions(lang).map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </Select>
      </div>
      {name.localName && <HideLocalName hidden={hidden} onChange={setHidden} />}
      {changed && (
        <div className={styles.actions}>
          <Button type="submit">Save local name</Button>
        </div>
      )}
    </form>
  );
}
