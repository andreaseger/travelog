import { useAppConfig } from "../lib/config.ts";
import { LayerChoices } from "../map/LayerChoices.tsx";
import styles from "./settings/Settings.module.css";

/** What the maps on this device show besides the trip: the same choices as a map's layers button. */
export function MapLayersField() {
  const config = useAppConfig().data;
  // The schematic map has no layers.
  if (!config?.openMap && !config?.googleMapsApiKey) return null;
  return (
    <div className={styles.layers}>
      <span className={styles.settingLabel}>Map layers</span>
      <LayerChoices mapStyle={!config.googleMapsApiKey} />
    </div>
  );
}
