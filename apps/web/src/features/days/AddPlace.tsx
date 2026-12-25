import { useEffect, useRef } from "react";
import { ActionRow, Sheet } from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import type { LatLng } from "../../map/index.ts";
import type { DayContext } from "../day/context.ts";
import { whereIs, type Nearness } from "../nearness.ts";
import { AddPlaceField, type NewIdea } from "../stop/AddPlaceField.tsx";
import styles from "./Days.module.css";

/** Finds an Idea or a new place for the day, or goes on to record one that no search knows. */
export function AddPlace({
  ctx,
  dayWord,
  ideas,
  areas,
  near,
  onClose,
  onAddIdea,
  onAddNew,
  onShow,
  onFind,
}: {
  ctx: DayContext;
  /** "Today", "Thu 23 Dec". */
  dayWord: string;
  /** Every Idea of the Trip, the closest first. */
  ideas: readonly Idea[];
  areas: Nearness["areas"];
  near: LatLng | null;
  onClose: () => void;
  onAddIdea: (idea: Idea, date: string) => void;
  onAddNew: (idea: NewIdea, date?: string) => Promise<boolean>;
  onShow: (idea: Idea) => void;
  /** Opens the form for a find, with what was typed so far. */
  onFind: (start: string) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  // Once the sheet is open: what you came for is typing.
  useEffect(() => body.current?.querySelector("input")?.focus(), []);
  return (
    <Sheet open title={`Add to ${dayWord}`} onClose={onClose}>
      <div ref={body} className={styles.add}>
        <AddPlaceField
          label={`Find a place for ${dayWord}`}
          ideas={ideas}
          where={(idea) => whereIs(idea, areas, ctx.destination)}
          localOf={ctx.localOf}
          days={ctx.stopDays}
          day={ctx.date}
          near={near}
          onAddIdea={onAddIdea}
          onAddNew={onAddNew}
          onShow={onShow}
          onForm={onFind}
        />
        <ActionRow
          icon="add_location_alt"
          label="Record a find"
          text={ctx.date === ctx.today ? "Pinned where you stand" : "With a name, category or notes"}
          chevron
          onClick={() => onFind("")}
        />
      </div>
    </Sheet>
  );
}
