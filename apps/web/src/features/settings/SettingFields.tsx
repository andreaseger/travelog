import {
  CITY_KM,
  CURRENCIES,
  LOCAL_NAME_LANGUAGES,
  localNameLanguage,
  resolveSetting,
  type OwnSettings,
  type ResolvedSetting,
  type SettingKey,
  type SettingLevels,
  type SettingValues,
} from "@travelog/domain/rules";
import { useId, useState, type ReactNode } from "react";
import { Button, FilterChip, Select, TextField } from "../../components/index.ts";
import { CityField } from "../CityField.tsx";
import { formText, TimeZoneList } from "../route/forms.tsx";
import { useDraft } from "../useDraft.ts";
import { currencyName, languageName, settingLabel, settingText, sortLanguages } from "./settingText.ts";
import styles from "./Settings.module.css";

// The settings that inherit, one field each, the same on every level: the value that applies, where
// it comes from, and the way back to the value of the level above.

type FieldProps = {
  /** The levels down to the one shown. */
  levels: SettingLevels;
  onSet: (own: OwnSettings) => void;
  /** Shows the values without changing them. */
  readOnly?: boolean;
};

/** Where a value comes from; one set here offers the value it would have without that. */
export function SettingSource<K extends SettingKey>({
  setting,
  levels,
  onReset,
  readOnly,
}: {
  setting: K;
  levels: SettingLevels;
  onReset: () => void;
  readOnly?: boolean;
}) {
  const { own, from, inherited } = resolveSetting(setting, levels);
  if (own)
    return (
      <p className={styles.source}>
        <strong>Set here</strong>
        {!readOnly && (
          <Button variant="quiet" icon="undo" onClick={onReset}>
            Back to {settingText(setting, inherited)}
          </Button>
        )}
      </p>
    );
  // On the level of all Trips there is nothing above but what the app comes with.
  if (!levels.trip) return null;
  return <p className={styles.source}>{from === "trip" ? "From the Trip" : "From all Trips"}</p>;
}

function Row<K extends SettingKey>({
  setting,
  levels,
  onSet,
  readOnly,
  children,
}: FieldProps & { setting: K; children: (resolved: ResolvedSetting<SettingValues[K]>) => ReactNode }) {
  return (
    <fieldset className={styles.setting} aria-label={settingLabel[setting]}>
      {children(resolveSetting(setting, levels))}
      <SettingSource
        setting={setting}
        levels={levels}
        readOnly={readOnly}
        onReset={() => onSet({ [setting]: null })}
      />
    </fieldset>
  );
}

const KM = [CITY_KM, 50, 100, 130, 200, 300];

export function ReachSetting(props: FieldProps) {
  return (
    <Row setting="reachKm" {...props}>
      {({ value }) => {
        const km = Math.max(value, CITY_KM);
        return (
          <Select
            label={settingLabel.reachKm}
            hint="How far from a Stop its nearby Ideas reach, in a straight line"
            disabled={props.readOnly}
            value={km}
            onChange={(event) => props.onSet({ reachKm: Number(event.target.value) })}
          >
            {[...new Set([...KM, km])]
              .sort((a, b) => a - b)
              .map((choice) => (
                <option key={choice} value={choice}>
                  {choice === CITY_KM ? "City only" : `${choice} km`}
                </option>
              ))}
          </Select>
        );
      }}
    </Row>
  );
}

const byName = CURRENCIES.map((code) => ({ code, name: currencyName(code) })).sort((a, b) =>
  a.name.localeCompare(b.name),
);

export function CurrencySetting({
  setting,
  suggested = [],
  ...props
}: FieldProps & {
  setting: "currency" | "totalsCurrency";
  /** Listed first: the currencies of the Trip's countries. */
  suggested?: readonly string[];
}) {
  return (
    <Row setting={setting} {...props}>
      {({ value, inherited }) => {
        const first = [...new Set([value, inherited, "EUR", ...suggested])];
        return (
          <Select
            label={settingLabel[setting]}
            hint={
              setting === "currency"
                ? "Filled in when you add a price; any booking can use another"
                : "What sums are converted to"
            }
            disabled={props.readOnly}
            value={value}
            onChange={(event) => props.onSet({ [setting]: event.target.value })}
          >
            {first.map((code) => (
              <option key={code} value={code}>
                {currencyName(code)}
              </option>
            ))}
            <hr />
            {byName
              .filter(({ code }) => !first.includes(code))
              .map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
          </Select>
        );
      }}
    </Row>
  );
}

/** Always offered, as the names a reader of the Latin alphabet most often can't read. */
const COMMON = ["ja", "ko", "zh-Hans", "zh-Hant", "th"];

export function LocalNamesSetting({
  spoken = [],
  ...props
}: FieldProps & {
  /** The languages of the Trip's Destinations. */
  spoken?: readonly string[];
}) {
  // One switched off stays in the row, to switch it on again.
  const [added, setAdded] = useState<string[]>([]);
  return (
    <Row setting="localNames" {...props}>
      {({ value }) => {
        const on = sortLanguages(value);
        const offered = sortLanguages([...COMMON, ...spoken, ...on, ...added]);
        const set = (localNames: string[]) => props.onSet({ localNames: sortLanguages(localNames) });
        const rest = LOCAL_NAME_LANGUAGES.filter((tag) => !offered.includes(tag))
          .map((tag) => ({ tag, name: languageName(tag) }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return (
          <>
            <span className={styles.settingLabel}>{settingLabel.localNames}</span>
            <div className={styles.chips}>
              {offered.map((tag) => (
                <FilterChip
                  key={tag}
                  label={languageName(tag)}
                  pressed={on.includes(tag)}
                  disabled={props.readOnly}
                  onClick={() => {
                    setAdded([...added, tag]);
                    set(on.includes(tag) ? on.filter((t) => t !== tag) : [...on, tag]);
                  }}
                />
              ))}
            </div>
            <span className={`${styles.small} ${styles.muted}`}>
              Shown next to a place's name{on.length === 0 && ": none now"}
            </span>
            {!props.readOnly && (
              <Select
                label="Another language"
                className={styles.another}
                value=""
                onChange={(event) => set([...on, localNameLanguage(event.target.value)])}
              >
                <option value="">Choose…</option>
                {rest.map(({ tag, name }) => (
                  <option key={tag} value={tag}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </>
        );
      }}
    </Row>
  );
}

export function DayStartSetting(props: FieldProps) {
  const { value } = resolveSetting("dayStart", props.levels);
  const [draft, setDraft] = useDraft(value);
  const save = () => {
    if (draft && draft !== value) props.onSet({ dayStart: draft });
  };
  return (
    <Row setting="dayStart" {...props}>
      {() => (
        <TextField
          label={settingLabel.dayStart}
          type="time"
          mono
          required
          disabled={props.readOnly}
          hint="A single day can still start at another time"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => event.key === "Enter" && save()}
        />
      )}
    </Row>
  );
}

/** Home's name and time zone. A city from the list is saved at once, anything typed with Save. */
export function HomeSetting(props: FieldProps) {
  const zonesId = useId();
  return (
    <Row setting="home" {...props}>
      {({ value }) =>
        props.readOnly ? (
          <TextField
            label={settingLabel.home}
            hint="Where Trips start and end"
            disabled
            value={`${value.name}, ${value.timeZone}`}
          />
        ) : (
          <HomeForm
            key={`${value.name}|${value.timeZone}`}
            home={value}
            zonesId={zonesId}
            onSave={(home) => props.onSet({ home })}
          />
        )
      }
    </Row>
  );
}

function HomeForm({
  home,
  zonesId,
  onSave,
}: {
  home: SettingValues["home"];
  zonesId: string;
  onSave: (home: SettingValues["home"]) => void;
}) {
  const [typed, setTyped] = useState(false);
  return (
    <form
      className={styles.form}
      aria-label="Home"
      onInput={() => setTyped(true)}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const name = formText(data, "homeName");
        const timeZone = formText(data, "homeTimeZone");
        if (name && timeZone) onSave({ name, timeZone });
      }}
    >
      <div className={styles.fieldRow}>
        <CityField
          label={settingLabel.home}
          name="homeName"
          defaultValue={home.name}
          hint="Where Trips start and end"
          required
          onPick={(city) => city && onSave({ name: city.name, timeZone: city.timeZone })}
        />
        <TextField
          label="Home time zone"
          name="homeTimeZone"
          list={zonesId}
          autoComplete="off"
          required
          defaultValue={home.timeZone}
        />
        <TimeZoneList id={zonesId} />
      </div>
      {typed && (
        <div className={styles.actions}>
          <Button type="submit">Save Home</Button>
        </div>
      )}
    </form>
  );
}
