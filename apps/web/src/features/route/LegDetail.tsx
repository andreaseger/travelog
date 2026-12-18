import { useQuery } from "@tanstack/react-query";
import { legOptionModes } from "@travelog/domain/rules";
import { useState } from "react";
import { Button } from "../../components/Button.tsx";
import { LabelTab, StatusChip, type BookingStatus } from "../../components/Chip.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Menu } from "../../components/Menu.tsx";
import { useToast } from "../../components/Toast.tsx";
import { transportIcons } from "../../design/tokens.ts";
import { legQuery, type LegOption, type RouteMutations, type Segment } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { bookingStatuses, OptionForm } from "./forms.tsx";
import { formatDate, formatDuration, formatMoney } from "./format.ts";
import { ModePicker, ModeQuickAdd } from "./ModePicker.tsx";
import { stopName } from "./RouteTimeline.tsx";
import { DetailHead } from "./StopDetail.tsx";
import { legSummary, todoOwner } from "./timeline.ts";
import { LinkedTodos } from "./TodoPanel.tsx";
import styles from "./Route.module.css";
import { separated } from "../../components/Separated.tsx";

const modeIcon = (mode: string) => transportIcons[mode as keyof typeof transportIcons] ?? "commute";

/** Where a Leg starts or ends, for the new-Option form's defaults. */
function place(overview: Overview, stopId: string | null, end: "from" | "to") {
  const stop = overview.stops.find((s) => s.id === stopId);
  const destination = overview.destinations.find((d) => d.id === stop?.destinationId);
  if (!stop || !destination)
    return {
      name: overview.trip.homeName,
      timeZone: overview.trip.homeTimeZone,
      date: end === "from" ? overview.trip.startDate : overview.trip.endDate,
    };
  return { name: destination.name, timeZone: destination.timeZone, date: stop.departDate };
}

/**
 * A Leg: its Leg Options side by side (times, duration, price, Booking Status, Select), the
 * Segments of the one in focus, the To-dos about it, and a form for another Option.
 */
export function LegDetail({
  tripId,
  overview,
  legId,
  mutations,
  adding = false,
  onAddingChange,
  editable = true,
  onClose,
  onDeleted,
}: {
  tripId: string;
  overview: Overview;
  legId: string;
  mutations: RouteMutations;
  /** Whether the form for a new Leg Option is open (kept in the URL, so the timeline can open it). */
  adding?: boolean;
  onAddingChange: (adding: boolean) => void;
  /** The phone keeps to the essentials: Booking Status, Select, and the Segments. */
  editable?: boolean;
  onClose?: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const leg = useQuery(legQuery(tripId, legId));
  const [focus, setFocus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summary = overview.legs.find((l) => l.id === legId);
  if (!summary) return null;

  const from = stopName(overview, summary.fromStopId);
  const to = stopName(overview, summary.toStopId);
  const options = leg.data?.options ?? [];
  const shown = options.find((o) => o.id === focus) ?? options.find((o) => o.selected) ?? options[0];
  const generated = overview.todos.filter((t) => {
    const owner = todoOwner(overview, t);
    return owner?.type === "leg" && owner.id === legId;
  });
  const conflict = generated.some((t) => t.kind === "conflict");
  const travelDate = summary.selected?.segments[0]?.departDate;

  const deleteOption = (option: LegOption) =>
    mutations.deleteOption.mutate(option.id, {
      onSuccess: () =>
        toast.undoable(`${option.title} deleted`, () =>
          mutations.createOption.mutate({
            legId,
            id: option.id,
            title: option.title,
            mode: option.mode,
            bookingStatus: option.bookingStatus,
            price: option.price,
            currency: option.currency,
            notes: option.notes,
            select: option.selected,
            segments: option.segments.map(
              ({ legOptionId: _l, position: _p, createdAt: _c, updatedAt: _u, ...s }) => s,
            ),
          }),
        ),
    });

  return (
    <div className={styles.pane}>
      {onClose && (
        <>
          <DetailHead label="Leg" onClose={onClose} />
          <h2 className={styles.h2}>
            {from} → {to}
          </h2>
        </>
      )}
      {travelDate && <p className={`${styles.muted} ${styles.mono}`}>{formatDate(travelDate)}</p>}

      <LinkedTodos tripId={tripId} generated={generated} linkIds={[legId]} />

      <section className={styles.section} aria-label="Leg Options">
        <LabelTab as="h3">Leg Options</LabelTab>
        {leg.isPending && <p className={styles.muted}>Loading…</p>}
        {!leg.isPending && options.length === 0 && (
          <p className={styles.muted}>
            No Leg Option yet. Pick how you'd like to travel, or let the agent find some.
          </p>
        )}
        <div className={styles.options}>
          {options.map((option) => (
            <OptionCard
              key={option.id}
              option={option}
              conflict={option.selected && conflict}
              focused={option.id === shown?.id}
              busy={mutations.selectOption.isPending && mutations.selectOption.variables === option.id}
              onFocus={() => setFocus(option.id)}
              onSelect={() =>
                mutations.selectOption.mutate(option.id, {
                  onSuccess: () => toast.show({ message: `${option.title} selected`, icon: "check" }),
                })
              }
              onStatus={(bookingStatus) => mutations.updateOption.mutate({ id: option.id, bookingStatus })}
              onDelete={editable ? () => deleteOption(option) : undefined}
            />
          ))}
        </div>
      </section>

      {shown && (
        <section className={styles.section} aria-label={`Segments of ${shown.title}`}>
          <LabelTab as="h3">Segments · {shown.title}</LabelTab>
          {editable && (
            <ModePicker
              label={`Mode of ${shown.title}`}
              value={shown.mode}
              onChange={(mode) => mutations.updateOption.mutate({ id: shown.id, mode })}
            />
          )}
          {shown.segments.length === 0 && <p className={styles.muted}>No Segments yet.</p>}
          {shown.segments.map((s) => (
            <SegmentRow key={s.id} segment={s} />
          ))}
        </section>
      )}

      {editable &&
        (adding ? (
          <OptionForm
            from={place(overview, summary.fromStopId, "from")}
            to={place(overview, summary.toStopId, "to")}
            currency={overview.trip.currency}
            busy={mutations.createOption.isPending}
            onSubmit={(values) =>
              mutations.createOption.mutateAsync({ ...values, legId }).then((created) => {
                onAddingChange(false);
                setFocus(created.id);
              })
            }
            onCancel={() => onAddingChange(false)}
          />
        ) : (
          <>
            <ModeQuickAdd
              busy={
                mutations.createOption.isPending ? (mutations.createOption.variables?.mode ?? null) : null
              }
              onPick={(mode) =>
                mutations.createOption.mutate(
                  { legId, mode, ...(options.length === 0 && { select: true }) },
                  { onSuccess: (created) => setFocus(created.id) },
                )
              }
            />
            <div className={styles.actions}>
              <Button icon="add" onClick={() => onAddingChange(true)}>
                Add a Leg Option with details
              </Button>
              <Button variant="danger" icon="delete" onClick={() => setConfirmDelete(true)}>
                Delete Leg
              </Button>
            </div>
          </>
        ))}
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        label="Delete Leg"
        title={`Delete the Leg ${from} → ${to}?`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              icon="delete"
              busy={mutations.deleteLeg.isPending}
              onClick={() =>
                mutations.deleteLeg.mutate(legId, {
                  onSuccess: () => {
                    setConfirmDelete(false);
                    onDeleted();
                  },
                })
              }
            >
              Delete
            </Button>
          </>
        }
      >
        <p>
          Its{" "}
          {options.length === 1
            ? "Leg Option and its Segments go"
            : `${options.length} Leg Options and their Segments go`}{" "}
          too.
        </p>
      </Dialog>
    </div>
  );
}

function OptionCard({
  option,
  conflict,
  focused,
  busy,
  onFocus,
  onSelect,
  onStatus,
  onDelete,
}: {
  option: LegOption;
  conflict: boolean;
  focused: boolean;
  busy: boolean;
  onFocus: () => void;
  onSelect: () => void;
  onStatus: (status: LegOption["bookingStatus"]) => void;
  onDelete?: () => void;
}) {
  const summary = legSummary(option.segments);
  const modes = legOptionModes(option);
  return (
    <article
      className={styles.card}
      data-selected={option.selected || undefined}
      aria-label={`${option.title}${option.selected ? ", selected" : ""}`}
    >
      <div className={styles.cardHead}>
        <h4 className={styles.cardTitle}>
          <button
            type="button"
            className={styles.linkButton}
            aria-pressed={focused}
            aria-label={`Show the Segments of ${option.title}`}
            onClick={onFocus}
          >
            {option.title}
          </button>
        </h4>
        <Menu
          label={`Actions for ${option.title}`}
          items={[
            ...bookingStatuses.map((s) => ({
              id: s.value,
              label: `Mark as ${s.label.toLowerCase()}`,
              disabled: s.value === option.bookingStatus,
              onSelect: () => onStatus(s.value),
            })),
            ...(onDelete
              ? [
                  {
                    id: "delete",
                    label: "Delete Leg Option",
                    icon: "delete",
                    danger: true,
                    separated: true,
                    onSelect: onDelete,
                  },
                ]
              : []),
          ]}
        />
      </div>
      <span>
        <StatusChip status={(conflict ? "conflict" : option.bookingStatus) as BookingStatus} size="s" />
      </span>
      {modes.length > 0 && (
        <span className={styles.modes}>
          {modes.map((mode, i) => (
            <Icon key={`${mode}-${i}`} name={modeIcon(mode)} size={18} label={mode} />
          ))}
        </span>
      )}
      {summary ? (
        <>
          <span className={styles.mono}>{summary.times}</span>
          <span className={`${styles.small} ${styles.muted}`}>
            {separated([
              formatDuration(summary.minutes),
              option.segments.length > 1 &&
                `${option.segments.length - 1} change${option.segments.length > 2 ? "s" : ""}`,
            ])}
          </span>
        </>
      ) : (
        <span className={`${styles.small} ${styles.muted}`}>No Segments yet</span>
      )}
      <span className={styles.mono}>
        {option.price !== null && option.currency ? formatMoney(option.price, option.currency) : "–"}
      </span>
      {option.selected ? (
        <span className={styles.selectedTag}>
          <Icon name="check_circle" filled size={18} /> Selected
        </span>
      ) : (
        <Button busy={busy} onClick={onSelect} aria-label={`Select ${option.title}`}>
          Select
        </Button>
      )}
    </article>
  );
}

function SegmentRow({ segment: s }: { segment: Segment }) {
  const ticket = [
    s.coach && (/^\d/.test(s.coach) ? `Car ${s.coach}` : s.coach),
    s.seat && `Seat ${s.seat}`,
    s.platform && `Platform ${s.platform}`,
    s.bookingRef && `Ref ${s.bookingRef}`,
  ].filter(Boolean);
  const nextDay =
    s.arriveDate > s.departDate
      ? `+${Math.round((Date.parse(s.arriveDate) - Date.parse(s.departDate)) / 86_400_000)}`
      : "";
  return (
    <div className={styles.segment}>
      <Icon name={modeIcon(s.mode)} size={20} label={s.mode} />
      <div className={styles.segmentText}>
        <strong>{[s.carrier, s.number].filter(Boolean).join(" ") || s.mode}</strong>
        <span className={styles.small}>
          <span className={styles.mono}>dep {s.departTime}</span> {s.fromName}
          {s.fromCode && <span className={styles.mono}> {s.fromCode}</span>}
        </span>
        <span className={styles.small}>
          <span className={styles.mono}>
            arr {s.arriveTime}
            {nextDay}
          </span>{" "}
          {s.toName}
          {s.toCode && <span className={styles.mono}> {s.toCode}</span>}
        </span>
        {ticket.length > 0 && (
          <span className={`${styles.ticket} ${styles.small} ${styles.mono}`}>
            {ticket.map((t) => (
              <span key={t as string}>{t}</span>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
