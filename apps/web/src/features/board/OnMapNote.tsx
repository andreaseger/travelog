import { Button } from "../../components/index.ts";
import { isOn, type MapArea } from "../../map/index.ts";
import styles from "./Board.module.css";

type Placed = { lat: number | null; lng: number | null };

/** The Ideas on the part of the map shown, and those without a place, which no map has. All before there is a map. */
export const onMap = <T extends Placed>(ideas: readonly T[], area: MapArea | null): readonly T[] =>
  area ? ideas.filter(({ lat, lng }) => lat === null || lng === null || isOn(area, { lat, lng })) : ideas;

/** Says that the list follows the map, while that leaves some out. */
export function OnMapNote({ shown, all, onShowAll }: { shown: number; all: number; onShowAll: () => void }) {
  if (shown === all) return null;
  return (
    <p className={styles.onMap}>
      <output>
        {shown} of {all} on this part of the map
      </output>
      <Button variant="text" onClick={onShowAll}>
        Show all
      </Button>
    </p>
  );
}
