import { distanceMeters, positionOf, suggestedHopMode, type LatLng } from "@travelog/domain/rules";
import {
  ActionRow,
  Button,
  Icon,
  LinkButton,
  MarkShape,
  priorityText,
  separated,
} from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { categoryLabel, type DayContext } from "../day/context.ts";
import { DayStrip } from "../day/MoveSheet.tsx";
import { formatDistance, formatDuration, type VisitItem } from "../day/plan.ts";
import { OpeningHours, openText, useLoadHours } from "../OpeningHours.tsx";
import { useIdeaPicture } from "../pictures/useIdeaPicture.ts";
import { settingsAt } from "../settingsAt.ts";
import { tripClock } from "../tripClock.ts";
import sheet from "../day/VisitSheet.module.css";
import styles from "./Days.module.css";

/**
 * One place picked on a day, over the map that shows where it is: go there with the phone's map app,
 * show it to a driver, tick it off, look what else is near, or put it on another day with one tap.
 */
export function PlaceCard({
  idea,
  ctx,
  item,
  plannedOn,
  from,
  onPlan,
  onUnplan,
  onStatus,
  onLookAround,
  onEdit,
  onShowDriver,
}: {
  idea: Idea;
  ctx: DayContext;
  /** Its Visit on the day shown, if it has one. */
  item: VisitItem | undefined;
  /** The date it is planned for, on this day or another. */
  plannedOn: string | null;
  from: { at: LatLng; name: string; destinationId?: string | null } | null;
  onPlan: (date: string) => void;
  onUnplan: () => void;
  onStatus: (status: "planned" | "done" | "skipped") => void;
  /** Shows what else is near it. */
  onLookAround: () => void;
  onEdit: () => void;
  onShowDriver: () => void;
}) {
  const maps = useMapLinks();
  useLoadHours(ctx.tripId, idea);
  const picture = useIdeaPicture(ctx.tripId, ctx.overview, idea, { size: "low", rounded: true });
  const now = tripClock(ctx.overview);
  const at = positionOf(idea);
  // In a straight line, like the list; the way there is the map app's to find.
  const meters = from && at ? distanceMeters(from.at, at) : null;
  const start = from && { ...from.at, destinationId: from.destinationId ?? null };
  const mode =
    item?.hop?.mode ??
    (start && at ? suggestedHopMode(start, at, settingsAt(ctx.overview, ctx.date, start).travelMode) : null);
  const local = ctx.localOf(idea);
  const status = item?.entry.status;
  return (
    <article aria-label={idea.name}>
      <div className={styles.about}>
        {local && (
          <p className={styles.local} lang={local.lang}>
            {local.text}
          </p>
        )}
        <p className={styles.muted}>
          {separated([
            categoryLabel(idea.category),
            priorityText[idea.priority],
            formatDuration(item?.entry.durationMin ?? idea.durationMin),
            !item?.hoursProblem && openText(idea.hours, ctx.date, now),
            item && `${item.anchor ? "fixed at" : "about"} ${item.arrive}`,
          ])}
        </p>
        {meters !== null && (
          <p className={styles.muted}>
            {formatDistance(meters)} from {from!.name}
          </p>
        )}
        {item?.hoursProblem && (
          <p className={styles.warning}>
            <MarkShape status="conflict" size={11} />
            {item.hoursProblem}
          </p>
        )}
      </div>
      <div className={sheet.buttons}>
        <LinkButton variant="primary" size="large" {...maps.directions(idea, mode)}>
          Navigate
        </LinkButton>
        <Button size="large" onClick={onShowDriver}>
          Show driver
        </Button>
      </div>
      {picture.cover}
      {(status === "planned" || status === "done") && (
        <label className={styles.doneRow}>
          <input
            type="checkbox"
            aria-label={`${idea.name} done`}
            checked={status === "done"}
            onChange={() => onStatus(status === "done" ? "planned" : "done")}
          />
          Done
        </label>
      )}
      {status === "planned" && <ActionRow icon="redo" label="Skip" onClick={() => onStatus("skipped")} />}
      {status === "skipped" && (
        <ActionRow icon="undo" label="Don't skip" onClick={() => onStatus("planned")} />
      )}
      <section className={sheet.move} aria-label={plannedOn ? "Move to another day" : "Add to a day"}>
        <h3 className={sheet.line}>
          <Icon name="event" size={22} />
          {plannedOn ? "Move to another day" : "Add to a day"}
        </h3>
        <DayStrip
          days={ctx.stopDays}
          ctx={ctx}
          marked={plannedOn ?? undefined}
          hours={idea.hours}
          from={ctx.stopDays.find((d) => d.date >= ctx.today)?.date}
          onPick={onPlan}
        />
      </section>
      {plannedOn && (
        <ActionRow icon="event_busy" label={`Take off ${ctx.dayName(plannedOn)}`} onClick={onUnplan} />
      )}
      {at && <ActionRow icon="explore_nearby" label="What's near here" onClick={onLookAround} />}
      {!idea.picture && picture.open && (
        <ActionRow icon="image" label="Find a picture" onClick={picture.open} />
      )}
      <ActionRow
        icon="edit"
        label="Edit"
        text={item ? "Time, duration, price" : "Name, category, notes"}
        chevron
        onClick={onEdit}
      />
      {idea.notes && <p className={styles.notes}>{idea.notes}</p>}
      <dl className={styles.hours}>
        <dt>Opening hours</dt>
        <dd>
          <OpeningHours idea={idea} date={ctx.date} now={now} />
        </dd>
      </dl>
      <ActionRow icon="open_in_new" label={`Open in ${maps.name}`} opens={maps.place(idea)} />
    </article>
  );
}
