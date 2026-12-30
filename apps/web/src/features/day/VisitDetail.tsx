import { useEffect, useRef } from "react";
import {
  Button,
  DetailActions,
  DetailHead,
  Details,
  DetailSection,
  Facts,
  LinkButton,
  MarkShape,
  PriorityText,
  Segmented,
  Select,
  separated,
  TextField,
  TimeField,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { useUpdateEntry, type DayPlan } from "../../data/day.ts";
import { categoryLabel, type DayContext } from "./context.ts";
import { HopLine, warningFor } from "./DayPlanList.tsx";
import { DayGrid } from "./MoveSheet.tsx";
import { formatDuration, type EntryPatch, type VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import { useMapLinks } from "../../lib/mapApp.ts";
import { visitCurrency } from "../price.ts";
import { PriceField } from "../PriceField.tsx";
import { hopModeText } from "../settings/settingText.ts";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { OpeningHours, useLoadHours } from "../OpeningHours.tsx";
import { tripClock } from "../tripClock.ts";
import { useIdeaPicture } from "../pictures/useIdeaPicture.ts";
import { useDraft } from "../useDraft.ts";
import styles from "./day.module.css";

const statusOptions = [
  { value: "planned", label: "Planned" },
  { value: "done", label: "Done" },
  { value: "skipped", label: "Skipped" },
] as const;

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
  /** Opened from a Hop's small arrow: focus the Hop fields. */
  focusHop?: boolean;
  /** Shows the Idea itself, to edit it or plan it once more. */
  onOpenIdea?: () => void;
  onClose?: () => void;
}) {
  const maps = useMapLinks();
  const update = useUpdateEntry(ctx.tripId);
  const { entry } = item;
  const idea = entry.idea!;
  useLoadHours(ctx.tripId, idea);
  const picture = useIdeaPicture(ctx.tripId, ctx.overview, idea);
  const save = (patch: EntryPatch) => update.mutate({ id: entry.id, date: ctx.date, patch });
  const [duration, setDuration] = useDraft(entry.durationMin == null ? "" : String(entry.durationMin));
  const [hopMinutes, setHopMinutes] = useDraft(entry.hopMinutes == null ? "" : String(entry.hopMinutes));
  const hopSelect = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusHop) hopSelect.current?.querySelector("select")?.focus();
  }, [focusHop, entry.id]);
  const warning = warningFor(plan, item);

  const saveDuration = () => {
    const next = duration.trim() === "" ? null : Math.max(0, Math.round(Number(duration)));
    if (next !== entry.durationMin && !Number.isNaN(next)) save({ durationMin: next });
  };
  const saveHopMinutes = () => {
    const next = hopMinutes.trim() === "" ? null : Math.max(0, Math.round(Number(hopMinutes)));
    if (next !== entry.hopMinutes && !Number.isNaN(next)) save({ hopMinutes: next });
  };

  return (
    <Details>
      {picture.cover}
      <DetailHead
        icon={ideaCategoryIcons[idea.category as IdeaCategory]}
        kind={separated(["Visit", categoryLabel(idea.category)])}
        title={idea.name}
        local={ctx.localOf(idea)}
        actions={picture.find}
        onClose={onClose}
      />
      <Facts
        facts={[
          {
            label: "Time",
            value: (
              <>
                <strong>
                  {item.arrive} – {item.leave}
                </strong>
                {warning && (
                  <p className={styles.warning}>
                    <MarkShape status="conflict" size={11} />
                    {warning}
                  </p>
                )}
              </>
            ),
          },
          { label: "Priority", value: <PriorityText priority={idea.priority as Priority} /> },
          (!!idea.hours || !!idea.placeRef) && {
            label: "Opening hours",
            value: <OpeningHours idea={idea} date={ctx.date} now={tripClock(ctx.overview)} />,
          },
          idea.address && { label: "Address", value: idea.address },
          idea.notes && { label: "Notes", value: <span className={styles.notes}>{idea.notes}</span> },
        ]}
      />

      <DocumentsSection
        tripId={ctx.tripId}
        ownerType="idea"
        ownerId={idea.id}
        name={idea.name}
        onlyWithDocuments
      />
      <DetailSection label="Status and times">
        <Segmented
          label="Status"
          options={statusOptions}
          value={entry.status}
          onChange={(status) => actions.status(item, status)}
        />
        <div className={styles.fieldPair}>
          <TimeField
            label="Anchor time"
            value={entry.anchorTime}
            hint="A fixed time, such as a booking"
            onCommit={(time) => save({ anchorTime: time || null })}
          />
          <TextField
            label="Duration"
            type="number"
            inputMode="numeric"
            min={0}
            value={duration}
            placeholder={String(idea.durationMin)}
            suffix="min"
            hint={`The Idea says ${formatDuration(idea.durationMin)}`}
            onChange={(event) => setDuration(event.target.value)}
            onBlur={saveDuration}
            onKeyDown={(event) => event.key === "Enter" && saveDuration()}
          />
          <PriceField
            price={entry.price}
            currency={entry.currency}
            newCurrency={visitCurrency(ctx.overview, ctx.date, idea)}
            onCommit={save}
          />
        </div>
      </DetailSection>

      <DetailSection title="Hop to here">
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
            {Object.entries(hopModeText).map(([mode, text]) => (
              <option key={mode} value={mode}>
                {text}
              </option>
            ))}
          </Select>
          <TextField
            label="Minutes"
            type="number"
            inputMode="numeric"
            min={0}
            value={hopMinutes}
            placeholder={item.hop ? String(item.hop.minutes) : ""}
            suffix="min"
            onChange={(event) => setHopMinutes(event.target.value)}
            onBlur={saveHopMinutes}
            onKeyDown={(event) => event.key === "Enter" && saveHopMinutes()}
          />
        </div>
        {(entry.hopMode || entry.hopMinutes != null) && (
          <div className={styles.textActions}>
            <Button variant="text" onClick={() => save({ hopMode: null, hopMinutes: null })}>
              Back to the estimate
            </Button>
          </div>
        )}
      </DetailSection>

      <DetailSection title="Move to another day">
        <DayGrid
          days={ctx.stopDays}
          ctx={ctx}
          current={ctx.date}
          hours={idea.hours}
          onPick={(date) => actions.moveTo(item, date)}
        />
        <div className={styles.textActions}>
          <Button variant="text" onClick={() => actions.openMove(item)}>
            Another day…
          </Button>
          <Button variant="text" onClick={() => actions.remove(item)}>
            Remove from {ctx.dayName(ctx.date).split(" · ")[0]}
          </Button>
        </div>
      </DetailSection>

      <DetailActions>
        <LinkButton variant="text" icon="open_in_new" {...maps.place(idea)}>
          {maps.name}
        </LinkButton>
        <Button variant="text" icon="fullscreen" onClick={() => actions.showDriver(item)}>
          Show driver
        </Button>
        {onOpenIdea && (
          <Button variant="text" icon="lightbulb" onClick={onOpenIdea}>
            Open the Idea
          </Button>
        )}
      </DetailActions>
    </Details>
  );
}
