import { useEffect, useRef, useState } from "react";
import {
  Button,
  IconButton,
  LabelTab,
  LinkButton,
  ListRow,
  Pictogram,
  PlaceName,
  PriorityChip,
  Segmented,
  Select,
  TextField,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import { useUpdateEntry, type DayPlan, type DestinationIdea } from "../../data/day.ts";
import { categoryLabel, type DayContext } from "./context.ts";
import { HopLine, warningFor } from "./DayPlanList.tsx";
import { DayGrid } from "./MoveSheet.tsx";
import { formatDuration, placeUrl, type EntryPatch, type VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import styles from "./day.module.css";
import { Separated, separated } from "../../components/Separated.tsx";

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
 * moving it to another day, and opening it in Google Maps.
 */
export function VisitDetail({
  item,
  plan,
  ctx,
  actions,
  focusHop,
  onClose,
}: {
  item: VisitItem;
  plan: DayPlan;
  ctx: DayContext;
  actions: DayActions;
  /** Opened from a Hop's Change: focus the Hop fields. */
  focusHop?: boolean;
  onClose: () => void;
}) {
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
    <div className={styles.detail}>
      <div className={styles.detailHead}>
        <LabelTab>Visit</LabelTab>
        <IconButton icon="close" label="Close details" onClick={onClose} />
      </div>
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
        <LinkButton
          variant="primary"
          icon="open_in_new"
          href={placeUrl(idea)}
          target="_blank"
          rel="noopener"
          fullWidth
        >
          Open in Google Maps
        </LinkButton>
        <Button icon="fullscreen" fullWidth onClick={() => actions.showDriver(item)}>
          Show driver
        </Button>
        <Button variant="danger" icon="event_busy" fullWidth onClick={() => actions.remove(item)}>
          Remove from {ctx.dayName(ctx.date).split(" · ")[0]}
        </Button>
      </div>
    </div>
  );
}

/** An unscheduled Idea picked on the map or in the drawer: what it is and Add to this day. */
export function IdeaDetail({
  idea,
  ctx,
  onAdd,
  onClose,
}: {
  idea: DestinationIdea;
  ctx: DayContext;
  onAdd: () => void;
  onClose: () => void;
}) {
  return (
    <div className={styles.detail}>
      <div className={styles.detailHead}>
        <LabelTab>Idea</LabelTab>
        <IconButton icon="close" label="Close details" onClick={onClose} />
      </div>
      <div className={styles.detailTitle}>
        <Pictogram category={idea.category as IdeaCategory} size={56} />
        <div>
          <h2 className={styles.paneTitle}>
            <PlaceName
              name={idea.name}
              local={
                idea.localName
                  ? { text: idea.localName, lang: ctx.langOf(idea.destinationId) ?? "und" }
                  : undefined
              }
            />
          </h2>
          <p className={styles.muted}>
            {separated([categoryLabel(idea.category), formatDuration(idea.durationMin)])}
          </p>
        </div>
      </div>
      <div className={styles.chipRow}>
        <PriorityChip priority={idea.priority as Priority} />
      </div>
      {idea.notes && <p className={styles.notes}>{idea.notes}</p>}
      <div className={styles.detailActions}>
        <Button variant="primary" icon="add" fullWidth onClick={onAdd}>
          Add to {ctx.dayName(ctx.date).split(" · ")[0]}
        </Button>
        <LinkButton icon="open_in_new" href={placeUrl(idea)} target="_blank" rel="noopener" fullWidth>
          Open in Google Maps
        </LinkButton>
      </div>
    </div>
  );
}

/** The drawer of this Destination's unscheduled Ideas: drag one into the day, or Add. */
export function IdeaDrawer({
  ideas,
  ctx,
  selectedId,
  onSelect,
  onAdd,
}: {
  ideas: readonly DestinationIdea[];
  ctx: DayContext;
  selectedId?: string | null;
  onSelect: (id: string) => void;
  onAdd: (idea: DestinationIdea) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={styles.drawer} aria-label="Unscheduled Ideas">
      <button type="button" className={styles.drawerHead} aria-expanded={open} onClick={() => setOpen(!open)}>
        <LabelTab>Unscheduled Ideas</LabelTab>
        <span className={styles.mono}>{ideas.length}</span>
        <span className={styles.drawerToggle} aria-hidden="true">
          {open ? "−" : "+"}
        </span>
      </button>
      {open &&
        (ideas.length === 0 ? (
          <p className={styles.muted}>
            Every Idea of {ctx.destination?.name ?? "this Destination"} has a day.
          </p>
        ) : (
          <ul className={styles.drawerList}>
            {ideas.map((idea) => (
              // Dragging is the pointer shortcut; the Add button is the way in for keyboards.
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
              <li
                key={idea.id}
                draggable
                className={styles.drawerItem}
                onDragStart={(event) => {
                  event.dataTransfer.setData("application/x-travelog-idea", idea.id);
                  event.dataTransfer.effectAllowed = "copy";
                }}
              >
                <ListRow
                  media={<Pictogram category={idea.category as IdeaCategory} />}
                  title={
                    <PlaceName
                      name={idea.name}
                      local={
                        idea.localName
                          ? { text: idea.localName, lang: ctx.langOf(idea.destinationId) ?? "und" }
                          : undefined
                      }
                    />
                  }
                  meta={separated([categoryLabel(idea.category), formatDuration(idea.durationMin)])}
                  selected={selectedId === `idea:${idea.id}`}
                  onSelect={() => onSelect(`idea:${idea.id}`)}
                  trailing={
                    <Button icon="add" onClick={() => onAdd(idea)} aria-label={`Add ${idea.name}`}>
                      Add
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
