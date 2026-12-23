import { Button, IconButton, LabelTab, LinkButton, PlaceName } from "../../components/index.ts";
import type { PlanItem } from "../../data/day.ts";
import { categoryLabel, type DayContext } from "./context.ts";
import { HopLine, visitName } from "./DayPlanList.tsx";
import { formatDuration, type SegmentItem, type VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import { useMapLinks } from "../../lib/mapApp.ts";
import styles from "./day.module.css";
import { Separated } from "../../components/Separated.tsx";

/** Where the Hop to this item starts, in words: "from Umeda Sky Building". */
function fromName(items: readonly PlanItem[], key: string): string | undefined {
  const index = items.findIndex((i) => i.key === key);
  for (let i = index - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === "segment" || item.kind === "arrival") return item.segment.toName;
    if (item.kind === "ride") return item.ride.toName;
    if ("stay" in item) return item.stay.name;
    if ((item.kind === "visit" || item.kind === "note") && item.entry.idea && item.entry.status !== "skipped")
      return item.entry.idea.name;
  }
  return undefined;
}

/**
 * Next up on Today: the next Visit with its estimated time in mono large, the Hop to get there,
 * Navigate (directions in the phone's map app) and Show driver. Yellow top edge: this is "now".
 */
export function NextUpVisit({
  item,
  items,
  ctx,
  actions,
}: {
  item: VisitItem;
  items: readonly PlanItem[];
  ctx: DayContext;
  actions: DayActions;
}) {
  const maps = useMapLinks();
  const idea = item.entry.idea!;
  const local = ctx.localOf(item.entry);
  const from = fromName(items, item.key);
  const duration = item.entry.durationMin ?? idea.durationMin;
  return (
    <article className={styles.nextUp} aria-label="Next up">
      <div className={styles.nextHead}>
        <LabelTab variant="now">Next up</LabelTab>
        <span className={styles.monoLarge} aria-label={`${item.anchor ? "At" : "About"} ${item.arrive}`}>
          {item.arrive}
        </span>
      </div>
      <h2 className={styles.nextName}>
        <PlaceName name={idea.name} />
      </h2>
      <p className={styles.nextMeta}>
        <Separated
          parts={[
            local && <span lang={local.lang}>{local.text}</span>,
            categoryLabel(idea.category),
            formatDuration(duration),
            item.anchor && `Anchor\u00a0${item.anchor}`,
          ]}
        />
      </p>
      {item.hop && (
        <HopLine
          hop={{ ...item.hop }}
          plain
          action={from ? <span className={styles.hopFrom}>from {from}</span> : undefined}
        />
      )}
      <div className={styles.nextActions}>
        <LinkButton variant="primary" size="large" icon="near_me" {...maps.directions(idea, item.hop?.mode)}>
          Navigate
        </LinkButton>
        <Button size="large" icon="fullscreen" onClick={() => actions.showDriver(item)}>
          Show driver
        </Button>
      </div>
      <div className={styles.nextStatus}>
        <Button icon="check" fullWidth onClick={() => actions.status(item, "done")}>
          Mark done
        </Button>
        <IconButton
          icon="redo"
          label={`Skip ${visitName(item)}`}
          onClick={() => actions.status(item, "skipped")}
        />
      </div>
    </article>
  );
}

/**
 * A Segment as a ticket card: departure in mono large, car, seat and platform in mono, the
 * booking reference, Show ticket and directions to the station. As Next up it gets the yellow edge.
 */
export function TicketCard({ item, nextUp }: { item: SegmentItem; nextUp: boolean }) {
  const maps = useMapLinks();
  const s = item.segment;
  const details = [
    ["Car", s.coach],
    ["Seat", s.seat],
    ["Platform", s.platform],
    ["Booking", s.bookingRef],
  ].filter((d): d is [string, string] => !!d[1]);
  const station = { name: s.fromName, lat: s.fromLat, lng: s.fromLng };
  return (
    <article
      className={nextUp ? styles.nextUp : styles.ticket}
      aria-label={nextUp ? "Next up" : "Next ticket"}
    >
      <div className={styles.nextHead}>
        <LabelTab variant={nextUp ? "now" : "ink"}>{nextUp ? "Next up" : "Next ticket"}</LabelTab>
        <span className={styles.monoLarge}>{s.departTime}</span>
      </div>
      <h2 className={styles.nextName}>{[s.carrier, s.number].filter(Boolean).join(" ") || s.mode}</h2>
      <p className={`${styles.mono} ${styles.ticketRoute}`}>
        <span>{[s.fromCode, s.departTime].filter(Boolean).join(" ")}</span>
        <span aria-hidden="true">→</span>
        <span>
          {[s.toCode, s.arriveTime].filter(Boolean).join(" ")}
          {s.arriveDate !== s.departDate && " +1"}
        </span>
      </p>
      <p className={styles.nextMeta}>
        {s.fromName} → {s.toName}
      </p>
      {details.length > 0 && (
        <dl className={styles.ticketDetails}>
          {details.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd className={styles.mono}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {s.notes && <p className={styles.nextMeta}>{s.notes}</p>}
      <div className={styles.nextActions}>
        <LinkButton
          variant={nextUp ? "primary" : "secondary"}
          size="large"
          icon="near_me"
          {...maps.directions(station, "transit")}
        >
          To the station
        </LinkButton>
        <Button size="large" icon="confirmation_number" disabledReason="No ticket attached yet">
          Show ticket
        </Button>
      </div>
    </article>
  );
}
