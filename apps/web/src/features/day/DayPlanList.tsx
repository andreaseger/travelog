import { daysBetween } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import {
  Button,
  HopRow,
  Icon,
  ListRow,
  Menu,
  Pictogram,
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
import { modeWords } from "../route/timeline.ts";
import { PriceText } from "../PriceField.tsx";
import { useMapLinks } from "../../lib/mapApp.ts";
import styles from "./day.module.css";
import { Separated, separated } from "../../components/Separated.tsx";

type Hop = NonNullable<PlanItem["hop"]>;
const hopWords: Record<Hop["mode"], string> = {
  walk: "walk",
  transit: "by transit",
  taxi: "by taxi",
  car: "by car",
};
const hopIcons = { walk: "walk", transit: "metro", taxi: "taxi", car: "car" } as const;

/** "26 min by transit", "6 min walk · 380 m". */
export function hopText(hop: Hop): string {
  const text = `${formatDuration(hop.minutes)} ${hopWords[hop.mode]}`;
  return separated([text, hop.mode === "walk" && hop.meters ? formatDistance(hop.meters) : null]);
}

export function HopLine({ hop, action, plain }: { hop: Hop; action?: ReactNode; plain?: boolean }) {
  return (
    <HopRow
      mode={hopIcons[hop.mode]}
      text={separated([hopText(hop), hop.source === "manual" && "set by hand"])}
      estimate={hop.source === "estimate"}
      action={action}
      plain={plain}
    />
  );
}

/** The warning on an item, in words. */
export function warningFor(plan: DayPlan, item: PlanItem): string | undefined {
  for (const w of plan.warnings) {
    if (w.kind === "lateForAnchor" && w.key === item.key)
      return `Arrives ${formatDuration(w.minutes)} late for the ${item.anchor} Anchor`;
    if (w.kind === "pastDeadline" && w.key === item.key)
      return `Arrives ${formatDuration(w.minutes)} after check-out time`;
  }
  return undefined;
}

export const visitName = (item: VisitItem) => item.entry.idea?.name ?? item.entry.note ?? "Note";

/** A Segment's mode on an ink tile, the same size as a pictogram. */
export function SegmentTile({ mode }: { mode: string }) {
  const icons: Record<string, string> = {
    flight: "flight",
    train: "train",
    bus: "directions_bus",
    ferry: "directions_boat",
    car: "directions_car",
  };
  return (
    <span className={styles.ticketTile} aria-hidden="true">
      <Icon name={icons[mode] ?? "train"} filled size={18} />
    </span>
  );
}

/**
 * A Segment as a ticket row: both ends with their times, the carrier and the booking reference.
 * Landing after an overnight Segment reads "Arrive · Incheon", with the flight in the meta.
 */
export function SegmentRow({ item, time }: { item: SegmentItem | ArrivalItem; time: string }) {
  const s = item.segment;
  const from = s.fromCode ?? s.fromName;
  const to = s.toCode ?? s.toName;
  const service = [s.carrier, s.number].filter(Boolean).join(" ");
  const arrival = item.kind === "arrival";
  return (
    <ListRow
      leading={<span className={styles.mono}>{time}</span>}
      media={<SegmentTile mode={s.mode} />}
      title={arrival ? `Arrive · ${s.toName}` : service || `${s.fromName} → ${s.toName}`}
      meta={
        <span className={styles.ticketMeta}>
          <span className={styles.mono}>
            {arrival && service && `${service} · `}
            {from} {s.departTime} → {to} {s.arriveTime}
            {arrival && ` +${daysBetween(s.departDate, s.arriveDate)}`}
          </span>
          {s.bookingRef && <span className={styles.mono}>Ref {s.bookingRef}</span>}
        </span>
      }
      className={styles.ticketRow}
    />
  );
}

/**
 * A ride to or from a Stopover that has no times yet: where it goes, how, and about how long it
 * takes. Its tile is an outline, because nothing about it is settled.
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
      media={
        <span className={styles.noteTile} aria-hidden="true">
          <Icon name={mode ? transportIcons[mode] : "more_horiz"} size={18} />
        </span>
      }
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
  ctx,
  warning,
}: {
  item: PlanItem;
  time: string;
  ctx: DayContext;
  warning?: string;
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
      media={<Pictogram category="stay" stop={ctx.stopNumberOf(stay.stopId)} />}
      title={title}
      meta={warning ? <span className={styles.warning}>{warning}</span> : meta}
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
  /** The key of Next up, marked in sign yellow (today only). */
  nextUpKey?: string | null;
  selectedId?: string | null;
  onSelect?: (key: string) => void;
  /** Desktop: "Change" on a Hop opens the entry's detail at its Hop. */
  onChangeHop?: (key: string) => void;
  /** A row dropped away from the list: on a day in the strip or pager. */
  onDropOnDay?: (item: VisitItem, point: { x: number; y: number }) => boolean;
  /** A row is being dragged (true) or was let go (false). */
  onDragChange?: (dragging: boolean) => void;
  label: string;
};

/**
 * A Day Plan as rows: Visits and notes in order with the Hop leading to each, the derived blocks
 * (check-out, Segments as ticket rows, check-in) in place but fixed, and the Stay framing the day.
 * Rows reorder by dragging or the keyboard; times preview live while dragging.
 */
export function DayPlanList({
  plan,
  ctx,
  actions,
  keys,
  phone,
  nextUpKey,
  selectedId,
  onSelect,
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
        phone
          ? {
              id: "navigate",
              label: "Navigate",
              icon: "near_me",
              onSelect: () => maps.open(maps.directions(idea, item.hop?.mode).href),
            }
          : {
              id: "maps",
              label: `Open in ${maps.name}`,
              icon: "open_in_new",
              onSelect: () => maps.open(maps.place(idea).href),
            },
        { id: "driver", label: "Show driver", icon: "fullscreen", onSelect: () => actions.showDriver(item) },
      );
    }
    if (item.kind === "visit") {
      if (status === "planned") {
        menu.push(
          {
            id: "done",
            label: "Mark done",
            icon: "check",
            separated: true,
            onSelect: () => actions.status(item, "done"),
          },
          { id: "skip", label: "Skip", icon: "redo", onSelect: () => actions.status(item, "skipped") },
        );
      } else {
        menu.push({
          id: "planned",
          label: status === "done" ? "Not done yet" : "Don't skip",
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
      { id: "move", label: "Move to…", icon: "event", onSelect: () => actions.openMove(item) },
      {
        id: "remove",
        label: "Remove from day",
        icon: "event_busy",
        danger: true,
        separated: true,
        onSelect: () => actions.remove(item),
      },
    );
    return menu;
  };

  const hopAbove = (item: PlanItem) => {
    const hop = (shown.get(item.key) ?? item).hop;
    if (!hop || preview) return item.hop && <HopLine hop={item.hop} />;
    const change =
      onChangeHop && isEntry(item) ? (
        <Button variant="quiet" onClick={() => onChangeHop(item.key)}>
          Change
        </Button>
      ) : undefined;
    return <HopLine hop={hop} action={change} />;
  };

  // On the phone a long-press drags the row; the handle would crowd out the name.
  const renderRow = (item: PlanItem, index: number, handle: ReactNode) => {
    const time = timeOf(item);
    const warning = warningFor(preview ?? plan, item);
    if (item.kind === "segment" || item.kind === "arrival") return <SegmentRow item={item} time={time} />;
    if (item.kind === "ride") return <RideRow ride={item.ride} time={time} />;
    if (!isEntry(item)) return <StayRow item={item} time={time} ctx={ctx} warning={warning} />;
    const { entry } = item;
    const menu = <Menu label={`Actions for ${visitName(item)}`} items={menuFor(item, index)} />;
    if (item.kind === "note" || !entry.idea) {
      return (
        <ListRow
          leading={<span className={styles.mono}>{time}</span>}
          media={
            <span className={styles.noteTile} aria-hidden="true">
              <Icon name="sticky_note_2" size={18} />
            </span>
          }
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
        stop={ctx.stopNumber}
        category={idea.category as IdeaCategory}
        name={idea.name}
        local={ctx.localOf(idea)}
        meta={separated([
          categoryLabel(idea.category),
          formatDuration(duration),
          item.anchor && `Anchor\u00a0${item.anchor}`,
        ])}
        anchor={!!item.anchor}
        warning={warning}
        waiting={waiting.has(item.key)}
        state={state}
        selected={selectedId === item.key}
        onSelect={onSelect && (() => onSelect(item.key))}
        onToggleDone={
          phone ? () => actions.status(item, entry.status === "done" ? "planned" : "done") : undefined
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
          if (item && isEntry(item)) actions.openMove(item);
        }}
        renderItem={(item, { handle, overlay }) => (
          <>
            {!overlay && hopAbove(item)}
            {renderRow(item, movable.indexOf(item), handle)}
            {!overlay && notesUnder.has(item.key) && (
              <LegNotes overview={ctx.overview} leg={notesUnder.get(item.key)!} />
            )}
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

/** "3 Visits · 1 h 15 by transit · 6 min walking · ends 20:36", plus prices when entries have them. */
export function DayTotals({ plan }: { plan: DayPlan }) {
  const visits = plan.items.filter((i) => i.kind === "visit").length;
  const { walkMinutes, walkMeters, transitMinutes, roadMinutes } = plan.totals;
  const prices = new Map<string, number>();
  for (const item of plan.items) {
    if (isEntry(item) && item.entry.price != null && item.entry.currency)
      prices.set(item.entry.currency, (prices.get(item.entry.currency) ?? 0) + item.entry.price);
  }
  const parts = [
    `${visits} ${visits === 1 ? "Visit" : "Visits"}`,
    walkMinutes > 0 &&
      `${formatDuration(walkMinutes)} walking${walkMeters ? ` (${formatDistance(walkMeters)})` : ""}`,
    transitMinutes > 0 && `${formatDuration(transitMinutes)} by transit`,
    roadMinutes > 0 && `${formatDuration(roadMinutes)} by taxi or car`,
    plan.items.length > 0 && `ends ${plan.items.at(-1)!.leave}`,
  ].filter(Boolean);
  return (
    <p className={styles.totals}>
      <Separated
        parts={[
          ...parts,
          ...[...prices].map(([currency, amount]) => (
            <span key={currency} className={styles.mono}>
              <PriceText price={amount} currency={currency} />
            </span>
          )),
        ]}
      />
    </p>
  );
}
