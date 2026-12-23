import { Select } from "../components/index.ts";
import { chooseMapApp, mapAppChoices, mapAppNames, useMapLinks, type MapApp } from "../lib/mapApp.ts";

/** Which map app opens a place; kept on this device only. */
export function MapAppField() {
  const { app: chosen } = useMapLinks();
  return (
    <Select
      label="Open places in"
      hint="Only on this device"
      value={chosen}
      onChange={(event) => chooseMapApp(event.target.value as MapApp)}
    >
      {mapAppChoices().map((app) => (
        <option key={app} value={app}>
          {app === "system" ? "Ask the phone (any map app)" : mapAppNames[app]}
        </option>
      ))}
    </Select>
  );
}
