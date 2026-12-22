import { outingText } from "@travelog/domain/rules";
import { Icon } from "../../components/index.ts";
import type { Overview } from "../../data/trip.ts";
import { useNearness } from "../nearness.ts";
import styles from "./OutingsLine.module.css";

/**
 * "Day trip · Mutianyu" or, on a Travel Day, "Stopover · Taiyuan" in a day's header: it follows
 * from the Visits outside the city, so there is nothing to set.
 */
export function OutingsLine({
  tripId,
  overview,
  date,
}: {
  tripId: string;
  overview: Overview;
  date: string;
}) {
  const outings = useNearness(tripId, overview).outings.get(date) ?? [];
  if (!outings.length) return null;
  return (
    <div className={styles.line}>
      {outings.map((outing) => (
        <span key={outing.area.key} className={styles.trip}>
          <Icon name={outing.kind === "stopover" ? "transfer_within_a_station" : "tour"} size={18} />
          {outingText(outing)}
        </span>
      ))}
    </div>
  );
}
