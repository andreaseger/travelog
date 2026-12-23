import { CITY_KM, MAX_REACH_KM, resolveSetting, type SettingLevels } from "@travelog/domain/rules";
import { useState } from "react";
import { Button, FilterChip, TextField } from "../../components/index.ts";
import { SettingSource } from "../settings/SettingFields.tsx";
import styles from "./Stop.module.css";

const CHOICES = [CITY_KM, 50, 100, 200, 300];
const reachText = (km: number) => (km <= CITY_KM ? "City only" : `Within ${km} km`);

/**
 * How far around the Stop Ideas still count as near: "Within 130 km", and pressed a few usual
 * distances and any other. `draft` is the distance tried out while it is open, null while closed;
 * the map draws it as a ring. Every choice is saved at once.
 */
export function ReachControl({
  name,
  reachKm,
  levels,
  draft,
  onDraft,
  onSave,
}: {
  /** The Destination's. */
  name: string;
  reachKm: number;
  /** Down to the Stop, to say where the distance comes from. */
  levels: SettingLevels;
  draft: number | null;
  onDraft: (km: number | null) => void;
  /** Null goes back to the distance of the Trip. */
  onSave: (km: number | null) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const open = draft !== null;
  const km = typed === null ? null : Number(typed);
  const valid = km !== null && typed !== "" && Number.isInteger(km) && km >= 0 && km <= MAX_REACH_KM;
  const save = () => {
    if (valid && km !== reachKm) onSave(km);
    if (valid) setTyped(null);
  };
  return (
    <div className={styles.reach}>
      <Button
        variant="quiet"
        icon={open ? "expand_less" : "radar"}
        aria-expanded={open}
        aria-label={`${reachText(reachKm)} of ${name}: change the distance`}
        onClick={() => {
          setTyped(null);
          onDraft(open ? null : reachKm);
        }}
      >
        {reachText(reachKm)}
      </Button>
      {open && (
        <fieldset className={styles.reachPanel} aria-label={`How far around ${name}`}>
          <div className={styles.reachChoices}>
            {CHOICES.map((choice) => (
              <FilterChip
                key={choice}
                label={choice === CITY_KM ? "City only" : `${choice} km`}
                pressed={choice === CITY_KM ? reachKm <= CITY_KM : reachKm === choice}
                onClick={() => {
                  setTyped(null);
                  onDraft(choice);
                  onSave(choice);
                }}
              />
            ))}
          </div>
          <TextField
            className={styles.reachField}
            label="Another distance"
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_REACH_KM}
            mono
            suffix="km"
            value={typed ?? String(reachKm)}
            hint="In a straight line. An hour by fast train can be 200 km."
            error={typed && !valid ? `Enter whole kilometres, up to ${MAX_REACH_KM}` : undefined}
            onChange={(event) => {
              setTyped(event.target.value);
              const next = Number(event.target.value);
              if (event.target.value && next >= 0 && next <= MAX_REACH_KM) onDraft(next);
            }}
            onBlur={save}
            onKeyDown={(event) => event.key === "Enter" && save()}
          />
          <SettingSource
            setting="reachKm"
            levels={levels}
            onReset={() => {
              setTyped(null);
              onDraft(resolveSetting("reachKm", levels).inherited);
              onSave(null);
            }}
          />
        </fieldset>
      )}
    </div>
  );
}
