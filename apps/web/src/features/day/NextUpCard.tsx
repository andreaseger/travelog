import { useState } from "react";
import { Button, DoneBox, Icon, IconButton, LinkButton, MarkShape, Sheet } from "../../components/index.ts";
import type { PlanItem } from "../../data/day.ts";
import { useDocumentAccess, useDocuments } from "../../data/documents.ts";
import { DocumentPreview } from "../documents/DocumentPreview.tsx";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { modeWords } from "../route/timeline.ts";
import type { DayContext } from "./context.ts";
import { HopLine, visitName } from "./DayPlanList.tsx";
import type { ArrivalItem, SegmentItem, VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import { knownHours, openText } from "../OpeningHours.tsx";
import { tripClock } from "../tripClock.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import styles from "./day.module.css";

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
 * Next up on today: the time as the largest thing on the screen and in blue, the place, how to get
 * there, then Navigate (directions in the phone's map app), Show driver, everything else, done.
 */
export function NextUpVisit({
  item,
  items,
  ctx,
  actions,
  compact,
  onOpen,
}: {
  item: VisitItem;
  items: readonly PlanItem[];
  ctx: DayContext;
  actions: DayActions;
  /** In a few lines, where it shares the screen with the map. */
  compact?: boolean;
  /** Opens the place's card. */
  onOpen: () => void;
}) {
  const maps = useMapLinks();
  const idea = item.entry.idea!;
  const local = ctx.localOf(idea);
  return (
    <article className={styles.nextUp} data-compact={compact || undefined} aria-label="Next up">
      <NextTime
        time={item.arrive}
        label={`${item.anchor ? "At" : "About"} ${item.arrive}`}
        fixed={!!item.anchor}
      />
      <h2 className={styles.nextName}>
        <button type="button" onClick={onOpen}>
          {idea.name}
        </button>
      </h2>
      {local && !compact && (
        <p className={styles.nextLocal} lang={local.lang}>
          {local.text}
        </p>
      )}
      {item.hop && (
        <div className={styles.nextHop}>
          <HopLine hop={item.hop} from={fromName(items, item.key)} plain />
        </div>
      )}
      {item.hoursProblem ? (
        <p className={styles.warning}>
          <MarkShape status="conflict" size={11} />
          {item.hoursProblem}
        </p>
      ) : (
        knownHours(idea.hours, ctx.date) && (
          <p className={styles.nextMeta}>{openText(idea.hours, ctx.date, tripClock(ctx.overview))}</p>
        )
      )}
      <div className={styles.nextActions}>
        <LinkButton variant="primary" size="large" {...maps.directions(idea, item.hop?.mode)}>
          Navigate
        </LinkButton>
        <Button size="large" onClick={() => actions.showDriver(item)}>
          Show driver
        </Button>
        <IconButton
          icon="more_horiz"
          label={`Actions for ${visitName(item)}`}
          tooltip={false}
          aria-haspopup="dialog"
          onClick={() => actions.openSheet(item, true)}
        />
        <DoneBox
          key={item.key}
          name={visitName(item)}
          done={false}
          onToggle={() => actions.status(item, "done")}
        />
      </div>
    </article>
  );
}

function NextTime({ time, label, fixed }: { time: string; label?: string; fixed?: boolean }) {
  return (
    <div className={styles.nextWhen}>
      <span className={styles.nextUpWord}>
        Next up
        {fixed && <Icon name="lock" size={16} label="Fixed time" />}
      </span>
      <span className={styles.nextTime} role={label ? "img" : undefined} aria-label={label}>
        {time}
      </span>
    </div>
  );
}

/**
 * The next Segment with what its ticket says: car, seat, platform and booking reference, Show ticket and
 * directions to the station. As Next up it looks like any Next up, else it is a part of the day.
 */
export function TicketCard({
  tripId,
  item,
  nextUp,
  compact,
  alone,
}: {
  tripId: string;
  item: SegmentItem | ArrivalItem;
  nextUp: boolean;
  compact?: boolean;
  /** Opened by hand, so not "next". */
  alone?: boolean;
}) {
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
      data-compact={compact || undefined}
      aria-label={nextUp ? "Next up" : alone ? "Ticket" : "Next ticket"}
    >
      {nextUp ? <NextTime time={s.departTime} /> : !alone && <p className={styles.ticketWord}>Next ticket</p>}
      <h2 className={nextUp ? styles.nextName : styles.ticketName}>
        {s.fromName} → {s.toName}
      </h2>
      <p className={styles.ticketRoute}>
        {[s.carrier, s.number].filter(Boolean).join(" ") || modeWords([s.mode])} ·{" "}
        {[s.fromCode, s.departTime].filter(Boolean).join(" ")} →{" "}
        {[s.toCode, s.arriveTime].filter(Boolean).join(" ")}
        {s.arriveDate !== s.departDate && " +1"}
      </p>
      {details.length > 0 && (
        <dl className={styles.ticketDetails}>
          {details.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {s.notes && <p className={styles.nextMeta}>{s.notes}</p>}
      <div className={styles.ticketActions}>
        <LinkButton
          variant={nextUp ? "primary" : "secondary"}
          size="large"
          {...maps.directions(station, "transit")}
        >
          To the station
        </LinkButton>
        <ShowTicket tripId={tripId} segment={s} />
      </div>
    </article>
  );
}

/** The Documents of the Segment's Leg Option: a single one opens at once, of several you pick. */
function ShowTicket({ tripId, segment }: { tripId: string; segment: SegmentItem["segment"] }) {
  const { enabled } = useDocumentAccess();
  const documents = useDocuments(tripId).data?.documents ?? [];
  const [open, setOpen] = useState(false);
  if (!enabled) return null;
  const tickets = documents.filter((d) => d.ownerType === "legOption" && d.ownerId === segment.legOptionId);
  const [first] = tickets;
  const close = () => setOpen(false);
  return (
    <>
      <Button
        size="large"
        disabledReason={first ? undefined : "No Document linked to this Leg yet"}
        onClick={() => setOpen(true)}
      >
        Show ticket
      </Button>
      {open && first && tickets.length === 1 && (
        <DocumentPreview tripId={tripId} document={first} onClose={close} />
      )}
      {open && tickets.length > 1 && (
        <Sheet title="Tickets" subtitle={`${segment.fromName} → ${segment.toName}`} onClose={close}>
          <DocumentsSection
            tripId={tripId}
            ownerType="legOption"
            ownerId={segment.legOptionId}
            name={`${segment.fromName} → ${segment.toName}`}
            inside
          />
        </Sheet>
      )}
    </>
  );
}
