import { Select, useToast } from "../components/index.ts";
import { chooseMapApp, mapAppChoices, mapAppNames, useMapLinks, type MapApp } from "../lib/mapApp.ts";

/** Which map app opens a place; kept on this device only. */
export function MapAppField() {
  const toast = useToast();
  const { app: chosen } = useMapLinks();
  return (
    <Select
      label="Open places in"
      value={chosen}
      onChange={(event) => {
        chooseMapApp(event.target.value as MapApp);
        toast.show({ message: "Saved on this device" });
      }}
    >
      {mapAppChoices().map((app) => (
        <option key={app} value={app}>
          {app === "system" ? "Ask the phone (any map app)" : mapAppNames[app]}
        </option>
      ))}
    </Select>
  );
}
