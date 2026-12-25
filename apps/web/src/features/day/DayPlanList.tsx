import { daysBetween } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import {
  HopRow,
  Icon,
  IconButton,
  ListRow,
  Menu,
  CategoryIcon,
  SortableList,
  VisitRow,
  type IdeaCategory,
  type MenuItem,
} from "../../components/index.ts";
import type { DayPlan, PlanItem } from "../../data/day.ts";
import { useWaitingIds } from "../../data/offline.ts";
import { categoryLabel, type DayContext } from "./context.ts";
import {
  formatDistance,
  formatDuration,
  isEntry,
  isFrame,
  recomputePlan,
  type ArrivalItem,
  type RideItem,
  type SegmentItem,
  type VisitItem,
} from "./plan.ts";
import { LegNotes, legWithNotes } from "./LegNotes.tsx";
import type { DayActions } from "./useDayActions.tsx";
import { transportIcons } from "../../design/tokens.ts";
import { plural } from "../route/format.ts";
import { clockText, legSummary, modeWords } from "../route/timeline.ts";
import { knownHours } from "../OpeningHours.tsx";
import { tripClock } from "../tripClock.ts";
import { PriceText } from "../PriceField.tsx";
import { useMapLinks } from "../../lib/mapApp.ts";
import styles from "./day.module.css";
import { Separated, separated } from "../../components/Separated.tsx";

type Hop = NonNullable<PlanItem["hop"]>;
const hopWords: Record<Hop["mode"], string> = {
  walk: "Walk",
  transit: "By transit",
  taxi: "By taxi",
  car: "By car",
};
const hopIcons = { walk: "walk", transit: "metro", taxi: "taxi", car: "car" } as const;

/** How to get to the next place: the icon says how, the text how long: "26 min", "6 min · 380 m". */
export function HopLine({
  hop,
  from,
  onChange,
  plain,
}: {
  hop: Hop;
  /** Where it starts, when the row above doesn't say so. */
  from?: string;
  onChange?: () => void;
  plain?: boolean;
}) {
  const time = formatDuration(hop.minutes);
  return (
    <HopRow
      mode={hopIcons[hop.mode]}
      how={hopWords[hop.mode]}
      text={separated([
        from ? `${time} from ${from}` : time,
        hop.mode === "walk" && !!hop.meters && formatDistance(hop.meters),
        hop.source === "manual" && "set by hand",
      ])}
      estimate={hop.source === "estimate"}
      onChange={onChange}
      plain={plain}
    />
  );
}

/** The warning on an item, in words. */
export function warningFor(plan: DayPlan, item: PlanItem): string | undefined {
  const late = plan.warnings.flatMap((w) => {
    if (w.kind === "lateForAnchor" && w.key === item.key)
      return `Arrives ${formatDuration(w.minutes)} late for the ${item.anchor} Anchor`;
    if (w.kind === "pastDeadline" && w.key === item.key)
      return `Arrives ${formatDuration(w.minutes)} after check-out time`;
    return [];
  });
  return [item.hoursProblem, late[0]].filter(Boolean).join(" · ") || undefined;
}

export const visitName = (item: VisitItem) => item.entry.idea?.name ?? item.entry.note ?? "Note";

/** The icon of a Segment's way of travel. */
export function SegmentIcon({ mode }: { mode: string }) {
  const icons: Record<string, string> = {
    flight: "flight",
    train: "train",
    bus: "directions_bus",
    ferry: "directions_boat",
    car: "directions_car",
  };
  return <Icon name={icons[mode] ?? "train"} />;
}

/**
 * A Segment as a row: both ends with their times, the carrier and the booking reference.
 * Landing after an overnight Segment reads "Arrive · Incheon", with the flight in the meta.
 */
export function SegmentRow({
  item,
  time,
  onSelect,
}: {
  item: SegmentItem | ArrivalItem;
  time: string;
  onSelect?: () => void;
}) {
  const s = item.segment;
  const from = s.fromCode ?? s.fromName;
  const to = s.toCode ?? s.toName;
  const service = [s.carrier, s.number].filter(Boolean).join(" ");
  const arrival = item.kind === "arrival";
  return (
    <ListRow
      leading={<span className={styles.mono}>{time}</span>}
      media={<SegmentIcon mode={s.mode} />}
      onSelect={onSelect}
      title={arrival ? `Arrive · ${s.toName}` : service || `${s.fromName} → ${s.toName}`}
      meta={
        <Separated
          parts={[
            arrival && service,
            `${from}\u00a0${s.departTime} → ${to}\u00a0${s.arriveTime}${arrival ? ` +${daysBetween(s.departDate, s.arriveDate)}` : ""}`,
            clockText(legSummary([s])!.clock),
            s.bookingRef && `Ref\u00a0${s.bookingRef}`,
          ]}
        />
      }
    />
  );
}

/**
 * A ride to or from a Stopover that has no times yet: where it goes, how, and about how long it
 * takes. Muted, because nothing about it is settled.
 */
export function RideRow({
  ride,
  time,
}: {
  ride: Pick<RideItem["ride"], "fromName" | "toName" | "modes" | "minutes">;
  time: string;
}) {
  const mode = ride.modes[0];
  return (
    <ListRow
      leading={<span className={styles.mono}>{time}</span>}
      media={<Icon name={mode ? transportIcons[mode] : "more_horiz"} className={styles.quietIcon} />}
      title={`${ride.fromName} → ${ride.toName}`}
      meta={separated([
        ride.minutes > 0 && `≈ ${formatDuration(ride.minutes)}`,
        mode ? `by ${modeWords(ride.modes, "and")}, no times yet` : "How to travel isn't chosen yet",
      ])}
    />
  );
}

/** Leaving the Stay, check-out, check-in or coming back: derived from the Stays, never dragged. */
function StayRow({
  item,
  time,
  warning,
  selected,
  onSelect,
}: {
  item: PlanItem;
  time: string;
  warning?: string;
  selected?: boolean;
  onSelect?: (stayId: string) => void;
}) {
  if (!("stay" in item)) return null;
  const stay = item.stay;
  const title =
    item.key === "stay:start"
      ? `Leave ${stay.name}`
      : item.key === "stay:end"
        ? `Back at ${stay.name}`
        : item.kind === "checkOut"
          ? `Check out · ${stay.name}`
          : `Check in · ${stay.name}`;
  const meta =
    item.kind === "checkOut" && stay.checkOutTime
      ? `Check-out by ${stay.checkOutTime}`
      : item.kind === "checkIn" && stay.checkInTime
        ? `Check-in from ${stay.checkInTime}`
        : (stay.address ?? undefined);
  return (
    <ListRow
      leading={<span className={styles.mono}>{time}</span>}
      media={<CategoryIcon category="stay" />}
      title={title}
      meta={warning ? <span className={styles.warning}>{warning}</span> : meta}
      selected={selected}
      onSelect={onSelect && (() => onSelect(stay.id))}
    />
  );
}

export type DayPlanListProps = {
  plan: DayPlan;
  ctx: DayContext;
  actions: DayActions;
  /** Only these keys, in plan order (the phone's "Later today"); all items by default. */
  keys?: readonly string[];
  phone?: boolean;
  /** The key of Next up, in blue (today only). */
  nextUpKey?: string | null;
  /** Each Visit's number on the map, by key. */
  numbers?: ReadonlyMap<string, number | undefined>;
  /** What stands under a row, such as the free time after a Visit. */
  below?: (item: PlanItem) => ReactNode;
  selectedId?: string | null;
  onSelect?: (key: string) => void;
  /** The Stay whose details are open. */
  selectedStayId?: string | null;
  /** Makes the rows of the Stay framing the day open its details. */
  onSelectStay?: (stayId: string) => void;
  /** Makes the rows of Segments open their ticket. */
  onSelectSegment?: (item: SegmentItem | ArrivalItem) => void;
  /** Desktop: a Hop's small arrow opens the entry's detail at its Hop. */
  onChangeHop?: (key: string) => void;
  /** A row dropped away from the list: on a day in the strip or the phone's row of days. */
  onDropOnDay?: (item: VisitItem, point: { x: number; y: number }) => boolean;
  /** A row is being dragged (true) or was let go (false). */
  onDragChange?: (dragging: boolean) => void;
  label: string;
};

/**
 * A Day Plan as rows: Visits and notes in order with the Hop leading to each, the derived blocks
 * (check-out, Segments, check-in) in place but fixed, and the Stay framing the day.
 * Rows reorder by dragging or the keyboard; times preview live while dragging.
 */
export function DayPlanList({
  plan,
  ctx,
  actions,
  keys,
  phone,
  nextUpKey,
  numbers,
  below,
  selectedId,
  onSelect,
  selectedStayId,
  onSelectStay,
  onSelectSegment,
  onChangeHop,
  onDropOnDay,
  onDragChange,
  label,
}: DayPlanListProps) {
  const [preview, setPreview] = useState<DayPlan | null>(null);
  const waiting = useWaitingIds();
  const shown = new Map((preview ?? plan).items.map((item) => [item.key, item]));
  const allKeys = plan.items.map((item) => item.key);
  const wanted = keys ? new Set(keys) : null;
  const items = plan.items.filter((item) => !wanted || wanted.has(item.key));
  const start = items[0] && isFrame(items[0]) && items[0].key !== "stay:end" ? items[0] : undefined;
  const end = items.at(-1)?.key === "stay:end" ? items.at(-1) : undefined;
  const movable = items.filter((item) => !isFrame(item));

  /** The whole day's order with the shown part rearranged. */
  const fullOrder = (ids: readonly string[]) => {
    const queue = [...ids];
    return allKeys.map((key) => (movable.some((m) => m.key === key) ? queue.shift()! : key));
  };
  const timeOf = (item: PlanItem) => {
    const current = shown.get(item.key) ?? item;
    return item.key === "stay:start" ? current.leave : current.arrive;
  };

  const maps = useMapLinks();
  const menuFor = (item: VisitItem, index: number): MenuItem[] => {
    const idea = item.entry.idea;
    const { status } = item.entry;
    const menu: MenuItem[] = [];
    if (idea) {
      menu.push(
        {
          id: "maps",
          label: `Open in ${maps.name}`,
          icon: "open_in_new",
          onSelect: () => maps.open(maps.place(idea).href),
        },
        { id: "driver", label: "Show driver", icon: "fullscreen", onSelect: () => actions.showDriver(item) },
      );
    }
    if (item.kind === "visit") {
      // Done and not done yet is the box beside the menu.
      if (status === "planned") {
        menu.push({
          id: "skip",
          label: "Skip",
          icon: "redo",
          separated: true,
          onSelect: () => actions.status(item, "skipped"),
        });
      } else if (status === "skipped") {
        menu.push({
          id: "planned",
          label: "Don't skip",
          icon: "undo",
          separated: true,
          onSelect: () => actions.status(item, "planned"),
        });
      }
    }
    menu.push(
      {
        id: "up",
        label: "Move up",
        icon: "arrow_upward",
        separated: true,
        disabled: index === 0,
        onSelect: () => actions.moveBy(item, -1),
      },
      {
        id: "down",
        label: "Move down",
        icon: "arrow_downward",
        disabled: index === movable.length - 1,
        onSelect: () => actions.moveBy(item, 1),
      },
      { id: "move", label: "Move to another day", icon: "event", onSelect: () => actions.openMove(item) },
      {
        id: "remove",
        label: "Remove from day",
        icon: "event_busy",
        separated: true,
        onSelect: () => actions.remove(item),
      },
    );
    return menu;
  };

  const hopAbove = (item: PlanItem) => {
    const hop = (shown.get(item.key) ?? item).hop;
    if (!hop || preview) return item.hop && <HopLine hop={item.hop} />;
    return (
      <HopLine hop={hop} onChange={onChangeHop && isEntry(item) ? () => onChangeHop(item.key) : undefined} />
    );
  };

  // On the phone a long-press drags the row; the handle would crowd out the name.
  const renderRow = (item: PlanItem, index: number, handle: ReactNode) => {
    const time = timeOf(item);
    const warning = warningFor(preview ?? plan, item);
    if (item.kind === "segment" || item.kind === "arrival")
      return (
        <SegmentRow item={item} time={time} onSelect={onSelectSegment && (() => onSelectSegment(item))} />
      );
    if (item.kind === "ride") return <RideRow ride={item.ride} time={time} />;
    if (!isEntry(item))
      return (
        <StayRow
          item={item}
          time={time}
          warning={warning}
          selected={"stay" in item && item.stay.id === selectedStayId}
          onSelect={onSelectStay}
        />
      );
    const { entry } = item;
    const actionsFor = `Actions for ${visitName(item)}`;
    const menu = phone ? (
      <IconButton
        icon="more_horiz"
        label={actionsFor}
        tooltip={false}
        aria-haspopup="dialog"
        onClick={() => actions.openSheet(item)}
      />
    ) : (
      <Menu label={actionsFor} items={menuFor(item, index)} />
    );
    if (item.kind === "note" || !entry.idea) {
      return (
        <ListRow
          leading={<span className={styles.mono}>{time}</span>}
          media={<Icon name="sticky_note_2" className={styles.quietIcon} label="Note" />}
          title={<span className={styles.noteText}>{entry.note}</span>}
          trailing={menu}
          handle={phone ? undefined : handle}
        />
      );
    }
    const idea = entry.idea;
    const duration = entry.durationMin ?? idea.durationMin;
    const state =
      entry.status === "done"
        ? "done"
        : entry.status === "skipped"
          ? "skipped"
          : item.key === nextUpKey
            ? "nextUp"
            : "default";
    return (
      <VisitRow
        time={time}
        timeChanged={actions.changed.has(item.key)}
        category={idea.category as IdeaCategory}
        categoryLabel={categoryLabel(idea.category)}
        number={numbers?.get(item.key)}
        name={idea.name}
        local={ctx.localOf(idea)}
        meta={separated([
          formatDuration(duration),
          entry.status === "planned" &&
            knownHours(idea.hours, ctx.date, phone ? tripClock(ctx.overview) : undefined),
        ])}
        anchor={!!item.anchor}
        warning={warning}
        waiting={waiting.has(item.key)}
        state={state}
        selected={selectedId === item.key}
        onSelect={onSelect && (() => onSelect(item.key))}
        past={ctx.date < ctx.today}
        onToggleDone={
          entry.status === "skipped"
            ? undefined
            : () => actions.status(item, entry.status === "done" ? "planned" : "done")
        }
        trailing={menu}
        handle={phone ? undefined : handle}
      />
    );
  };

  // A Leg's notes go under the last of its Segments shown here, once.
  const notesUnder = new Map<string, NonNullable<ReturnType<typeof legWithNotes>>>();
  for (const item of items.toReversed()) {
    if (item.kind !== "segment" && item.kind !== "arrival") continue;
    const leg = legWithNotes(ctx.overview, item.segment.id);
    if (leg && ![...notesUnder.values()].includes(leg)) notesUnder.set(item.key, leg);
  }

  return (
    <div className={styles.plan}>
      {start && renderRow(start, -1, null)}
      <SortableList
        items={movable}
        getId={(item) => item.key}
        getLabel={(item) =>
          isEntry(item)
            ? visitName(item)
            : item.kind === "segment"
              ? "Segment"
              : item.kind === "ride"
                ? `${item.ride.fromName} → ${item.ride.toName}`
                : "Stay"
        }
        canDrag={isEntry}
        label={label}
        onPreview={(ids) => {
          setPreview(ids ? recomputePlan(plan, { keys: fullOrder(ids) }) : null);
          onDragChange?.(!!ids);
        }}
        onReorder={(ids) => {
          setPreview(null);
          actions.reorder(fullOrder(ids));
        }}
        onDropOutside={(id, point) => {
          const item = movable.find((m) => m.key === id);
          return !!item && isEntry(item) && !!onDropOnDay?.(item, point);
        }}
        onDropInPlace={(id) => {
          const item = movable.find((m) => m.key === id);
          if (item && isEntry(item)) (phone ? actions.openSheet : actions.openMove)(item);
        }}
        renderItem={(item, { handle, overlay }) => (
          <>
            {!overlay && hopAbove(item)}
            {renderRow(item, movable.indexOf(item), handle)}
            {!overlay && notesUnder.has(item.key) && (
              <LegNotes overview={ctx.overview} leg={notesUnder.get(item.key)!} />
            )}
            {!overlay && !preview && below?.(item)}
          </>
        )}
      />
      {end && (
        <>
          {hopAbove(end)}
          {renderRow(end, -1, null)}
        </>
      )}
    </div>
  );
}

/** "3 Visits · ends 20:36", or "Free". */
export function dayInShort(plan: DayPlan): string {
  const visits = plan.items.filter((i) => i.kind === "visit").length;
  const travels = plan.items.some((i) => i.kind === "segment" || i.kind === "ride");
  if (!plan.items.some(isEntry) && !travels) return "Free";
  return separated([
    visits > 0 && plural(visits, "Visit"),
    plan.items.length > 0 && `ends\u00a0${plan.items.at(-1)!.leave}`,
  ]);
}

/** What the day adds up to, below its rows: "6 min walking, 380 m · 1 h 15 by transit · ¥4,200". */
export function DayTotals({ plan }: { plan: DayPlan }) {
  const { walkMinutes, walkMeters, transitMinutes, roadMinutes } = plan.totals;
  const prices = new Map<string, number>();
  for (const item of plan.items) {
    if (isEntry(item) && item.entry.price != null && item.entry.currency)
      prices.set(item.entry.currency, (prices.get(item.entry.currency) ?? 0) + item.entry.price);
  }
  const parts = [
    walkMinutes > 0 &&
      `${formatDuration(walkMinutes)} walking${walkMeters ? `, ${formatDistance(walkMeters)}` : ""}`,
    transitMinutes > 0 && `${formatDuration(transitMinutes)} by transit`,
    roadMinutes > 0 && `${formatDuration(roadMinutes)} by taxi or car`,
    ...[...prices].map(([currency, amount]) => (
      <PriceText key={currency} price={amount} currency={currency} />
    )),
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <p className={styles.totals}>
      <Separated parts={parts} />
    </p>
  );
}
