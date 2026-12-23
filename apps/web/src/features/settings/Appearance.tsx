import { Icon, Segmented } from "../../components/index.ts";
import { useLookSettings, useSetLook, type LookSettings } from "../../data/look.ts";
import { stopTone } from "../../design/tokens.ts";
import { NightBlock } from "../../layouts/NightBar.tsx";
import { Section } from "./Section.tsx";
import styles from "./Settings.module.css";

const looks: { value: LookSettings["stopsLook"]; name: string }[] = [
  { value: "monochrome", name: "Monochrome" },
  { value: "coloured", name: "Coloured" },
];

/** Four Stops of a made-up Trip: one behind you, tonight, then booked, planned and no Stay yet. */
const sample = [
  { stop: 1, nights: Array.from({ length: 4 }, () => ({ bed: "booked", when: "past" }) as const) },
  {
    stop: 2,
    nights: [
      { bed: "booked", when: "tonight" },
      { bed: "booked", when: undefined },
      { bed: "booked", when: undefined },
    ],
  },
  { stop: 3, nights: Array.from({ length: 3 }, () => ({ bed: "planned", when: undefined }) as const) },
  { stop: 4, nights: Array.from({ length: 3 }, () => ({ bed: "none", when: undefined }) as const) },
] as const;

/** Theme and Stops: yours on every Trip and every device. Nobody else sees them. */
export function Appearance() {
  const look = useLookSettings();
  const setLook = useSetLook();
  return (
    <Section title="Appearance" as="h3">
      <div className={styles.look}>
        <span className={styles.lookLabel}>Theme</span>
        <div className={styles.themes}>
          <Segmented
            label="Theme"
            value={look.theme}
            onChange={(theme) => setLook.mutate({ theme })}
            options={[
              { value: "system", label: "System", icon: <Icon name="contrast" size={18} /> },
              { value: "light", label: "Light", icon: <Icon name="light_mode" size={18} /> },
              { value: "dark", label: "Dark", icon: <Icon name="dark_mode" size={18} /> },
            ]}
          />
        </div>
      </div>
      <fieldset className={styles.look}>
        <legend className={styles.lookLabel}>Stops</legend>
        <div className={styles.looks}>
          {looks.map(({ value, name }) => (
            <label key={value} className={styles.lookCard}>
              <span className={styles.lookName}>
                <input
                  type="radio"
                  name="stops-look"
                  value={value}
                  checked={look.stopsLook === value}
                  onChange={() => setLook.mutate({ stopsLook: value })}
                />
                {name}
              </span>
              {/* Each card shows its own look, whatever the page has. */}
              <span className={styles.sample} data-stops={value} aria-hidden="true">
                {sample.map(({ stop, nights }) => (
                  <span
                    key={stop}
                    className={styles.sampleStop}
                    style={{ flexGrow: nights.length }}
                    data-stop={stopTone(stop)}
                  >
                    {nights.map((night, i) => (
                      <NightBlock key={i} {...night} />
                    ))}
                  </span>
                ))}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </Section>
  );
}
