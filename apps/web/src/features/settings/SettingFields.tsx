import {
  CITY_KM,
  CURRENCIES,
  LONG_WALK_MAX_METERS,
  LOCAL_NAME_LANGUAGES,
  localNameLanguage,
  resolveSetting,
  type OwnSettings,
  type ResolvedSetting,
  type SettingKey,
  type SettingLevels,
  type SettingValues,
  TAXI_MAX_METERS,
  WALK_MAX_METERS,
} from "@travelog/domain/rules";
import type { HopMode } from "@travelog/domain/schema";
import { Link, useParams } from "@tanstack/react-router";
import { useId, useState, type ReactNode } from "react";
import { Button, FilterChip, Select, TextField, TimeField } from "../../components/index.ts";
import { CityField } from "../CityField.tsx";
import { formText, TimeZoneList } from "../route/forms.tsx";
import {
  currencyName,
  hopModeText,
  languageName,
  settingLabel,
  settingText,
  sortLanguages,
} from "./settingText.ts";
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

/** Where a value comes from, with the way there; one set here offers the value it would have without that. */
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
  const { tripId } = useParams({ strict: false });
  const { own, from, inherited } = resolveSetting(setting, levels);
  if (own)
    return readOnly ? null : (
      <p className={styles.source}>
        <Button variant="text" onClick={onReset}>
          Back to {settingText(setting, inherited)}
        </Button>
      </p>
    );
  // On the level of all Trips there is nothing above but what the app comes with.
  if (!levels.trip) return null;
  return (
    <p className={styles.source}>
      From{" "}
      {from === "trip" && tripId ? (
        <Link to="/trips/$tripId/settings" params={{ tripId }} hash="defaults">
          Trip settings
        </Link>
      ) : (
        <Link to="/settings" search={{ from: tripId }} hash="defaults">
          Settings
        </Link>
      )}
    </p>
  );
}

function Row<K extends SettingKey>({
  setting,
  levels,
  onSet,
  readOnly,
  wide,
  children,
}: FieldProps & {
  setting: K;
  /** Across both columns. */
  wide?: boolean;
  children: (resolved: ResolvedSetting<SettingValues[K]>) => ReactNode;
}) {
  const resolved = resolveSetting(setting, levels);
  return (
    <fieldset
      className={wide ? `${styles.setting} ${styles.wide}` : styles.setting}
      aria-label={settingLabel[setting]}
      data-inherited={(!!levels.trip && !resolved.own) || undefined}
    >
      {children(resolved)}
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

const km = (meters: number) => `${meters / 1000} km`;
/** What the travel mode means for a Hop too short or too far for it. */
const travelModeHint: Record<HopMode, string> = {
  walk: `For Hops up to ${km(LONG_WALK_MAX_METERS)}; longer ones go by transit`,
  transit: `For Hops over ${km(WALK_MAX_METERS)}; shorter ones are walked`,
  taxi: `For Hops over ${km(WALK_MAX_METERS)}; shorter ones are walked, and over ${km(TAXI_MAX_METERS)} it is transit`,
  car: `For Hops over ${km(WALK_MAX_METERS)}; shorter ones are walked`,
};

export function TravelModeSetting(props: FieldProps) {
  return (
    <Row setting="travelMode" {...props}>
      {({ value }) => (
        <Select
          label={settingLabel.travelMode}
          hint={travelModeHint[value]}
          disabled={props.readOnly}
          value={value}
          onChange={(event) => props.onSet({ travelMode: event.target.value as HopMode })}
        >
          {Object.entries(hopModeText).map(([mode, text]) => (
            <option key={mode} value={mode}>
              {text}
            </option>
          ))}
        </Select>
      )}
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
    <Row setting="localNames" wide {...props}>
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
            <span className={styles.small}>
              Shown next to a place's name{on.length === 0 && ": none now"}
            </span>
            {!props.readOnly && (
              <Select
                label="Another language"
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
  return (
    <Row setting="dayStart" {...props}>
      {({ value }) => (
        <TimeField
          label={settingLabel.dayStart}
          required
          disabled={props.readOnly}
          hint="A single day can still start at another time"
          value={value}
          onCommit={(dayStart) => props.onSet({ dayStart })}
        />
      )}
    </Row>
  );
}

/** Home's name and time zone. A city from the list is saved at once, anything typed on leaving the two. */
export function HomeSetting(props: FieldProps) {
  const zonesId = useId();
  return (
    <Row setting="home" wide {...props}>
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
  const save = (form: HTMLFormElement) => {
    const data = new FormData(form);
    const name = formText(data, "homeName");
    const timeZone = formText(data, "homeTimeZone");
    if (name && timeZone && (name !== home.name || timeZone !== home.timeZone)) onSave({ name, timeZone });
  };
  return (
    // Leaving the two fields saves them, as leaving any other field does.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      aria-label="Home"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) save(event.currentTarget);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        save(event.currentTarget);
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
        {/* Enter saves too. */}
        <button type="submit" aria-label="Save Home" hidden />
      </div>
    </form>
  );
}
