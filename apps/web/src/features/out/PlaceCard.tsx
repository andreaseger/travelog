import { distanceMeters, estimateHop, type LatLng } from "@travelog/domain/rules";
import { Button, LinkButton, Pictogram, PlaceName, PriorityChip, separated } from "../../components/index.ts";
import type { DestinationIdea } from "../../data/day.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { PlaceHours } from "../board/IdeaDetail.tsx";
import { categoryLabel, type DayContext } from "../day/context.ts";
import { DayGrid } from "../day/MoveSheet.tsx";
import { formatDistance, formatDuration, type VisitItem } from "../day/plan.ts";
import { locationOf } from "./nearby.ts";
import styles from "./Out.module.css";

/**
 * One place picked in Out now, with what you'd do standing on the street: go there with the
 * phone's map app, show it to a driver, tick it off, or put it on another day with one tap.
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
  onShowDriver,
}: {
  idea: DestinationIdea;
  ctx: DayContext;
  /** Its Visit on the day shown, if it has one. */
  item: VisitItem | undefined;
  /** The date it is planned for, on this day or another. */
  plannedOn: string | null;
  from: { at: LatLng; name: string } | null;
  onPlan: (date: string) => void;
  onUnplan: () => void;
  onStatus: (status: "planned" | "done" | "skipped") => void;
  onShowDriver: () => void;
}) {
  const maps = useMapLinks();
  const at = locationOf(idea);
  // In a straight line, like the list; the way there is the map app's to find.
  const meters = from && at ? distanceMeters(from.at, at) : null;
  const mode = item?.hop?.mode ?? (from && at ? estimateHop(from.at, at).mode : null);
  const lang = ctx.langOf(idea.destinationId);
  const status = item?.entry.status;
  return (
    <article className={styles.card} aria-label={idea.name}>
      <div className={styles.cardHead}>
        <Pictogram category={idea.category} stop={plannedOn ? ctx.stopNumber : undefined} size={40} />
        <div className={styles.cardText}>
          {idea.localName && (
            <p className={styles.local}>
              <PlaceName name="" local={{ text: idea.localName, lang: lang ?? "und" }} />
            </p>
          )}
          <p className={styles.muted}>
            {separated([
              categoryLabel(idea.category),
              formatDuration(item?.entry.durationMin ?? idea.durationMin),
              item && `${item.anchor ? "Anchor" : "about"} ${item.arrive}`,
            ])}
          </p>
          {meters !== null && (
            <p className={styles.muted}>
              {formatDistance(meters)} from {from!.name}
            </p>
          )}
        </div>
        <PriorityChip priority={idea.priority} />
      </div>
      <div className={styles.pair}>
        <LinkButton variant="primary" size="large" icon="near_me" {...maps.directions(idea, mode)}>
          Navigate
        </LinkButton>
        <Button size="large" icon="fullscreen" onClick={onShowDriver}>
          Show driver
        </Button>
      </div>
      {item && status === "planned" && (
        <div className={styles.pair}>
          <Button icon="check" onClick={() => onStatus("done")}>
            Mark done
          </Button>
          <Button icon="redo" onClick={() => onStatus("skipped")}>
            Skip
          </Button>
        </div>
      )}
      {item && status !== "planned" && (
        <Button icon="undo" onClick={() => onStatus("planned")}>
          {status === "done" ? "Not done after all" : "Not skipped after all"}
        </Button>
      )}
      <section className={styles.days} aria-label={plannedOn ? "Move to a day" : "Add to a day"}>
        <h3 className={styles.heading}>{plannedOn ? "Move to" : "Add to"}</h3>
        <DayGrid days={ctx.stopDays} ctx={ctx} current={plannedOn ?? undefined} onPick={onPlan} />
        {plannedOn && (
          <Button variant="quiet" icon="event_busy" onClick={onUnplan}>
            Take off {ctx.dayName(plannedOn)}
          </Button>
        )}
      </section>
      {idea.notes && <p className={styles.notes}>{idea.notes}</p>}
      {idea.placeRef && (
        <dl className={styles.hours}>
          <dt>Opening hours</dt>
          <PlaceHours idea={idea} />
        </dl>
      )}
      <LinkButton variant="quiet" icon="open_in_new" {...maps.place(idea)}>
        Open in {maps.name}
      </LinkButton>
    </article>
  );
}
