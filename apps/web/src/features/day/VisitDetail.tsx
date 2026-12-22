import { useEffect, useRef, useState } from "react";
import {
  Button,
  IconButton,
  LabelTab,
  LinkButton,
  Pictogram,
  PlaceName,
  PriorityChip,
  Segmented,
  Select,
  TextField,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import { useUpdateEntry, type DayPlan } from "../../data/day.ts";
import { categoryLabel, type DayContext } from "./context.ts";
import { HopLine, warningFor } from "./DayPlanList.tsx";
import { DayGrid } from "./MoveSheet.tsx";
import { formatDuration, type EntryPatch, type VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import { useMapLinks } from "../../lib/mapApp.ts";
import styles from "./day.module.css";
import { Separated } from "../../components/Separated.tsx";

const statusOptions = [
  { value: "planned", label: "Planned" },
  { value: "done", label: "Done" },
  { value: "skipped", label: "Skipped" },
] as const;

/** A field that saves when it loses focus (or on Enter); a new saved value replaces the draft. */
function useDraft(value: string) {
  const [state, setState] = useState({ saved: value, draft: value });
  if (state.saved !== value) setState({ saved: value, draft: value });
  const draft = state.saved === value ? state.draft : value;
  return [draft, (next: string) => setState({ saved: value, draft: next })] as const;
}

/**
 * The detail pane of a Visit: the Idea, its times, status, Anchor, duration and Hop overrides,
 * moving it to another day, and opening it in the map app.
 */
export function VisitDetail({
  item,
  plan,
  ctx,
  actions,
  focusHop,
  onOpenIdea,
  onClose,
}: {
  item: VisitItem;
  plan: DayPlan;
  ctx: DayContext;
  actions: DayActions;
  /** Opened from a Hop's Change: focus the Hop fields. */
  focusHop?: boolean;
  /** Shows the Idea itself, to edit it or plan it once more. */
  onOpenIdea?: () => void;
  /** Left out inside a sheet, which has its own close button. */
  onClose?: () => void;
}) {
  const maps = useMapLinks();
  const update = useUpdateEntry(ctx.tripId);
  const { entry } = item;
  const idea = entry.idea!;
  const save = (patch: EntryPatch) => update.mutate({ id: entry.id, date: ctx.date, patch });
  const [anchor, setAnchor] = useDraft(entry.anchorTime ?? "");
  const [duration, setDuration] = useDraft(entry.durationMin == null ? "" : String(entry.durationMin));
  const [hopMinutes, setHopMinutes] = useDraft(entry.hopMinutes == null ? "" : String(entry.hopMinutes));
  const hopSelect = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusHop) hopSelect.current?.querySelector("select")?.focus();
  }, [focusHop, entry.id]);
  const warning = warningFor(plan, item);

  const saveAnchor = () => {
    const next = anchor || null;
    if (next !== entry.anchorTime) save({ anchorTime: next });
  };
  const saveDuration = () => {
    const next = duration.trim() === "" ? null : Math.max(0, Math.round(Number(duration)));
    if (next !== entry.durationMin && !Number.isNaN(next)) save({ durationMin: next });
  };
  const saveHopMinutes = () => {
    const next = hopMinutes.trim() === "" ? null : Math.max(0, Math.round(Number(hopMinutes)));
    if (next !== entry.hopMinutes && !Number.isNaN(next)) save({ hopMinutes: next });
  };

  return (
    <div className={onClose ? `${styles.detail} ${styles.detailPane}` : styles.detail}>
      {onClose && (
        <div className={styles.detailHead}>
          <LabelTab>Visit</LabelTab>
          <IconButton icon="close" label="Close details" onClick={onClose} />
        </div>
      )}
      <div className={styles.detailTitle}>
        <Pictogram category={idea.category as IdeaCategory} stop={ctx.stopNumber} size={56} />
        <div>
          <h2 className={styles.paneTitle}>
            <PlaceName name={idea.name} local={ctx.localOf(entry)} />
          </h2>
          <p className={styles.muted}>
            <Separated
              parts={[
                categoryLabel(idea.category),
                <span key="time" className={styles.mono}>
                  {item.arrive}–{item.leave}
                </span>,
                formatDuration(entry.durationMin ?? idea.durationMin),
              ]}
            />
          </p>
        </div>
      </div>
      <div className={styles.chipRow}>
        <PriorityChip priority={idea.priority as Priority} />
      </div>
      {warning && <p className={styles.warning}>{warning}</p>}
      {idea.notes && <p className={styles.notes}>{idea.notes}</p>}
      {idea.address && <p className={styles.muted}>{idea.address}</p>}

      <Segmented
        label="Status"
        options={statusOptions}
        value={entry.status}
        onChange={(status) => actions.status(item, status)}
      />

      <div className={styles.fieldPair}>
        <TextField
          label="Anchor time"
          type="time"
          mono
          value={anchor}
          hint="A fixed time, such as a booking"
          onChange={(event) => setAnchor(event.target.value)}
          onBlur={saveAnchor}
          onKeyDown={(event) => event.key === "Enter" && saveAnchor()}
        />
        <TextField
          label="Duration"
          type="number"
          inputMode="numeric"
          min={0}
          mono
          value={duration}
          placeholder={String(idea.durationMin)}
          suffix="min"
          hint={`The Idea says ${formatDuration(idea.durationMin)}`}
          onChange={(event) => setDuration(event.target.value)}
          onBlur={saveDuration}
          onKeyDown={(event) => event.key === "Enter" && saveDuration()}
        />
      </div>

      <section className={styles.detailSection} aria-label="Hop to here">
        <h3 className={styles.sectionTitle}>Hop to here</h3>
        {item.hop ? (
          <HopLine hop={item.hop} plain />
        ) : (
          <p className={styles.muted}>The first stop of the day.</p>
        )}
        <div className={styles.fieldPair} ref={hopSelect}>
          <Select
            label="Mode"
            value={entry.hopMode ?? ""}
            onChange={(event) => save({ hopMode: (event.target.value || null) as EntryPatch["hopMode"] })}
          >
            <option value="">Suggested</option>
            <option value="walk">Walk</option>
            <option value="transit">Transit</option>
            <option value="taxi">Taxi</option>
            <option value="car">Car</option>
          </Select>
          <TextField
            label="Minutes"
            type="number"
            inputMode="numeric"
            min={0}
            mono
            value={hopMinutes}
            placeholder={item.hop ? String(item.hop.minutes) : ""}
            suffix="min"
            onChange={(event) => setHopMinutes(event.target.value)}
            onBlur={saveHopMinutes}
            onKeyDown={(event) => event.key === "Enter" && saveHopMinutes()}
          />
        </div>
        {(entry.hopMode || entry.hopMinutes != null) && (
          <Button
            variant="quiet"
            icon="restart_alt"
            onClick={() => save({ hopMode: null, hopMinutes: null })}
          >
            Use the travel time estimate
          </Button>
        )}
      </section>

      <section className={styles.detailSection} aria-label="Move to another day">
        <h3 className={styles.sectionTitle}>Move to another day</h3>
        <DayGrid
          days={ctx.stopDays}
          ctx={ctx}
          current={ctx.date}
          onPick={(date) => actions.moveTo(item, date)}
        />
        <Button icon="event" onClick={() => actions.openMove(item)}>
          Move to…
        </Button>
      </section>

      <div className={styles.detailActions}>
        <LinkButton variant="primary" icon="open_in_new" {...maps.place(idea)} fullWidth>
          Open in {maps.name}
        </LinkButton>
        <Button icon="fullscreen" fullWidth onClick={() => actions.showDriver(item)}>
          Show driver
        </Button>
        {onOpenIdea && (
          <Button icon="lightbulb" fullWidth onClick={onOpenIdea}>
            Idea: hours, notes, edit
          </Button>
        )}
        <Button variant="danger" icon="event_busy" fullWidth onClick={() => actions.remove(item)}>
          Remove from {ctx.dayName(ctx.date).split(" · ")[0]}
        </Button>
      </div>
    </div>
  );
}
