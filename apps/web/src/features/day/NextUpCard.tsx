import { Button, Icon, IconButton, LinkButton } from "../../components/index.ts";
import type { PlanItem } from "../../data/day.ts";
import { modeWords } from "../route/timeline.ts";
import type { DayContext } from "./context.ts";
import { HopLine, visitName } from "./DayPlanList.tsx";
import type { SegmentItem, VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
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
 * Next up on Today: the time as the largest thing on the screen and in blue, the place, how to get
 * there, then Navigate (directions in the phone's map app), Show driver, everything else, done.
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
  const local = ctx.localOf(idea);
  return (
    <article className={styles.nextUp} aria-label="Next up">
      <NextTime
        time={item.arrive}
        label={`${item.anchor ? "At" : "About"} ${item.arrive}`}
        fixed={!!item.anchor}
      />
      <h2 className={styles.nextName}>{idea.name}</h2>
      {local && (
        <p className={styles.nextLocal} lang={local.lang}>
          {local.text}
        </p>
      )}
      {item.hop && (
        <div className={styles.nextHop}>
          <HopLine hop={item.hop} from={fromName(items, item.key)} plain />
        </div>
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
        <IconButton
          icon="check"
          size={24}
          label="Mark done"
          tooltip={false}
          onClick={() => actions.status(item, "done")}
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
      {nextUp ? <NextTime time={s.departTime} /> : <p className={styles.ticketWord}>Next ticket</p>}
      <h2 className={nextUp ? styles.nextName : styles.ticketName}>
        {[s.carrier, s.number].filter(Boolean).join(" ") || modeWords([s.mode])}
      </h2>
      <p className={styles.ticketRoute}>
        {[s.fromCode, s.departTime].filter(Boolean).join(" ")} →{" "}
        {[s.toCode, s.arriveTime].filter(Boolean).join(" ")}
        {s.arriveDate !== s.departDate && " +1"}
      </p>
      <p className={styles.nextMeta}>
        {s.fromName} → {s.toName}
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
        <Button size="large" disabledReason="No ticket attached yet">
          Show ticket
        </Button>
      </div>
    </article>
  );
}
