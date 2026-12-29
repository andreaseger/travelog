import { useId, type ReactNode } from "react";
import { setMapLayers, useMapLayers, type MapLayers } from "../lib/mapLayers.ts";
import styles from "./MapLayers.module.css";

const mapStyles: { value: MapLayers["style"]; name: string }[] = [
  { value: "quiet", name: "Quiet" },
  { value: "natural", name: "Natural" },
  { value: "outdoors", name: "Outdoors" },
  { value: "city", name: "City" },
];

/** The choices of a map's layers button, also in Settings: kept on this device, for every map. */
export function LayerChoices({
  mapStyle = true,
  transport = "Railways, subways, trams",
  children,
}: {
  /** False for a map that is drawn in greys only. */
  mapStyle?: boolean;
  /** What the switch adds to this map. */
  transport?: string;
  /** Below the switch: why there are no lines. */
  children?: ReactNode;
}) {
  const layers = useMapLayers();
  const id = useId();
  return (
    <>
      {mapStyle && (
        <fieldset className={styles.styles}>
          <legend className={styles.legend}>Map style</legend>
          {mapStyles.map(({ value, name }) => (
            <label key={value} className={styles.choice}>
              <input
                type="radio"
                name={id}
                checked={layers.style === value}
                onChange={() => setMapLayers({ style: value })}
              />
              {name}
            </label>
          ))}
        </fieldset>
      )}
      <label className={styles.choice}>
        <input
          type="checkbox"
          checked={layers.transport}
          aria-describedby={`${id}-transport`}
          aria-labelledby={`${id}-name`}
          onChange={(event) => setMapLayers({ transport: event.target.checked })}
        />
        <span>
          <span id={`${id}-name`}>Public transport</span>
          <small id={`${id}-transport`}>{transport}</small>
        </span>
      </label>
      {children}
    </>
  );
}
