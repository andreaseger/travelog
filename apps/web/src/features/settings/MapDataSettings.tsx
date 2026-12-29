import { useQuery } from "@tanstack/react-query";
import { Button } from "../../components/index.ts";
import { useHighSpeedRail } from "../../data/highSpeedRail.ts";
import { defaultsQuery } from "../../data/settings.ts";
import { dayOf } from "./settingText.ts";
import styles from "./Settings.module.css";

/** How old the high-speed railways on the map are, and a button that has the server fetch newer ones. */
export function MapDataSettings() {
  const { fetchedAt, updating, problem, update } = useHighSpeedRail();
  const mayUpdate = useQuery(defaultsQuery).data?.canEdit;
  return (
    <>
      <p>
        High-speed railways <span className={styles.muted}>from {dayOf(fetchedAt)}</span>
      </p>
      {mayUpdate && (
        <div className={styles.actions}>
          <Button busy={updating} onClick={update}>
            {updating ? "Updating…" : "Update"}
          </Button>
        </div>
      )}
      <output className={problem && !updating ? styles.error : styles.small}>
        {updating
          ? "This takes a few minutes. You can leave this page."
          : (problem ?? "New lines open a few times a year. Worth a click before you plan a trip.")}
      </output>
    </>
  );
}
