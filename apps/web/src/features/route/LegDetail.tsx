import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { legOptionModes } from "@travelog/domain/rules";
import { useState } from "react";
import { Button } from "../../components/Button.tsx";
import { LabelTab, StatusChip, type BookingStatus } from "../../components/Chip.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Menu } from "../../components/Menu.tsx";
import { Separated, separated } from "../../components/Separated.tsx";
import { useToast } from "../../components/Toast.tsx";
import { useTripFixes } from "../../data/fixes.ts";
import { transportIcons } from "../../design/tokens.ts";
import { legQuery, type LegOption, type RouteMutations, type Segment } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { BookingForm, legBookingStatuses, type LegPlace, NotesEditor, OptionEditForm } from "./forms.tsx";
import { formatDate, formatDuration, formatMoney } from "./format.ts";
import { ModeQuickAdd } from "./ModePicker.tsx";
import { stopName } from "./RouteTimeline.tsx";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { DetailHead } from "./StopDetail.tsx";
import { legSummary, todoOwner } from "./timeline.ts";
import { LinkedTodos } from "./TodoPanel.tsx";
import styles from "./Route.module.css";

export const modeIcon = (mode: string) => transportIcons[mode as keyof typeof transportIcons] ?? "commute";

/** Where a Leg starts or ends: its Stop's Destination, or Home. */
export function legPlace(overview: Overview, stopId: string | null, end: "from" | "to"): LegPlace {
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

/** Puts a deleted Leg Option back, Segments and all (the Undo of its toast). */
export function restoreOption(mutations: RouteMutations, legId: string, option: LegOption) {
  mutations.createOption.mutate({
    legId,
    id: option.id,
    ...(option.titleCustom && { title: option.title }),
    mode: option.mode,
    bookingStatus: option.bookingStatus,
    price: option.price,
    currency: option.currency,
    notes: option.notes,
    select: option.selected,
    segments: option.segments.map(
      ({ legOptionId: _l, position: _p, createdAt: _c, updatedAt: _u, ...s }) => s,
    ),
  });
}

export const LEG_NOTES_HINT = "Links, timetables, where to buy the ticket…";

type OpenForm = { kind: "edit" | "booking"; optionId: string } | null;

/**
 * A Leg in the detail pane or the phone's sheet: one card per Leg Option (mode, title, Booking
 * Status, and once booked its times, reference and seat), with Add booking for the usual single
 * ride, or No booking needed. Without a Leg Option, one tap on a mode makes one. The Leg's notes are
 * below. Everything else (several Segments, Stopovers, platforms) is on the Leg's All details page.
 */
export function LegDetail({
  tripId,
  overview,
  legId,
  mutations,
  onOpen,
  onClose,
}: {
  tripId: string;
  overview: Overview;
  legId: string;
  mutations: RouteMutations;
  onOpen: OpenRoute;
  onClose?: () => void;
}) {
  const toast = useToast();
  const leg = useQuery(legQuery(tripId, legId));
  const fixes = useTripFixes(tripId);
  const [form, setForm] = useState<OpenForm>(null);
  const [adding, setAdding] = useState(false);
  const summary = overview.legs.find((l) => l.id === legId);
  if (!summary) return null;

  const from = stopName(overview, summary.fromStopId);
  const to = stopName(overview, summary.toStopId);
  const options = leg.data?.options ?? [];
  const generated = overview.todos.filter((t) => {
    const owner = todoOwner(overview, t);
    return owner?.type === "leg" && owner.id === legId;
  });
  const conflict = generated.some((t) => t.kind === "conflict");
  const travelDate = summary.selected?.segments[0]?.departDate;
  const fromPlace = legPlace(overview, summary.fromStopId, "from");
  const toPlace = legPlace(overview, summary.toStopId, "to");

  const addOption = (mode: NonNullable<LegOption["mode"]>) =>
    mutations.createOption.mutate(
      { legId, mode, ...(options.length === 0 && { select: true }) },
      { onSuccess: () => setAdding(false) },
    );
  const deleteOption = (option: LegOption) =>
    mutations.deleteOption.mutate(option.id, {
      onSuccess: () =>
        toast.undoable(`${option.title} deleted`, () => restoreOption(mutations, legId, option)),
    });
  const busyMode = mutations.createOption.isPending ? (mutations.createOption.variables?.mode ?? null) : null;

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

      <LinkedTodos
        tripId={tripId}
        overview={overview}
        generated={generated}
        linkIds={[legId]}
        onOpen={onOpen}
      />

      <section className={styles.section} aria-label="Leg Options">
        <LabelTab as="h3">Leg Options</LabelTab>
        {leg.isPending && <p className={styles.muted}>Loading…</p>}
        {!leg.isPending && options.length === 0 && (
          <ModeQuickAdd label="How do you plan to travel?" busy={busyMode} onPick={addOption} />
        )}
        {options.map((option) => {
          const open = form?.optionId === option.id ? form.kind : null;
          const close = () => setForm(null);
          return (
            <OptionCard
              key={option.id}
              option={option}
              conflict={option.selected && conflict}
              alone={options.length === 1}
              busy={mutations.selectOption.isPending && mutations.selectOption.variables === option.id}
              onSelect={() =>
                mutations.selectOption.mutate(option.id, {
                  onSuccess: () => toast.show({ message: `${option.title} selected`, icon: "check" }),
                })
              }
              onStatus={(bookingStatus) => mutations.updateOption.mutate({ id: option.id, bookingStatus })}
              deciding={fixes.busy(`status:${option.id}`)}
              onNoBooking={() => fixes.noBooking(option, `${from} → ${to}`)}
              onBookAfterAll={() => fixes.bookAfterAll(option, `${from} → ${to}`)}
              onEdit={() => setForm({ kind: "edit", optionId: option.id })}
              onBook={() => setForm({ kind: "booking", optionId: option.id })}
              onDelete={() => deleteOption(option)}
            >
              {open === "edit" ? (
                <OptionEditForm
                  option={option}
                  busy={mutations.updateOption.isPending}
                  onSubmit={(patch) =>
                    mutations.updateOption.mutateAsync({ id: option.id, ...patch }).then(close)
                  }
                  onCancel={close}
                />
              ) : open === "booking" ? (
                <BookingForm
                  option={option}
                  from={fromPlace}
                  to={toPlace}
                  busy={mutations.bookOption.isPending}
                  onSubmit={(values) =>
                    mutations.bookOption.mutateAsync({ id: option.id, ...values }).then(close)
                  }
                  onCancel={close}
                />
              ) : undefined}
            </OptionCard>
          );
        })}
        {adding && (
          <div className={styles.addOption}>
            <ModeQuickAdd label="Another option by" busy={busyMode} onPick={addOption} />
            <Button variant="quiet" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        )}
      </section>

      <section className={styles.section} aria-label="Notes about this Leg">
        <LabelTab as="h3">Notes</LabelTab>
        <NotesEditor
          label="Notes about this Leg"
          value={summary.notes}
          hint={LEG_NOTES_HINT}
          busy={mutations.updateLeg.isPending}
          onSave={(notes) => mutations.updateLeg.mutateAsync({ id: legId, notes })}
        />
      </section>

      <div className={styles.legFoot}>
        {options.length > 0 && !adding && (
          <Button variant="quiet" icon="add" onClick={() => setAdding(true)}>
            Another option
          </Button>
        )}
        <Link to="/trips/$tripId/legs/$legId" params={{ tripId, legId }} className={styles.linkButton}>
          All details →
        </Link>
      </div>
    </div>
  );
}

/**
 * One Leg Option, compact: its mode and title, Booking Status, and when it has Segments their times,
 * booking reference and seat. The mode tile and the menu open its edit form; `children` is the
 * form that is open, shown in place of the details.
 */
function OptionCard({
  option,
  conflict,
  alone,
  busy,
  onSelect,
  deciding,
  onStatus,
  onNoBooking,
  onBookAfterAll,
  onEdit,
  onBook,
  onDelete,
  children,
}: {
  option: LegOption;
  conflict: boolean;
  /** The Leg's only Leg Option: nothing to choose between, so no Select. */
  alone: boolean;
  busy: boolean;
  onSelect: () => void;
  /** Its Booking Status is being saved. */
  deciding: boolean;
  onStatus: (status: LegOption["bookingStatus"]) => void;
  onNoBooking: () => void;
  onBookAfterAll: () => void;
  onEdit: () => void;
  onBook: () => void;
  onDelete: () => void;
  children?: React.ReactNode;
}) {
  const summary = legSummary(option.segments);
  const modes = legOptionModes(option);
  const [only] = option.segments;
  const single = option.segments.length === 1 ? only : undefined;
  const chip = (
    <StatusChip status={(conflict ? "conflict" : option.bookingStatus) as BookingStatus} size="s" />
  );
  const flexible = option.bookingStatus === "noBooking";
  return (
    <article
      className={styles.optionCard}
      data-selected={option.selected || undefined}
      aria-label={`${option.title}${option.selected ? ", selected" : ""}`}
    >
      <div className={styles.optionHead}>
        <button
          type="button"
          className={styles.modeTile}
          aria-label={`Change the mode of ${option.title}`}
          onClick={onEdit}
        >
          {modes.length ? (
            [...new Set(modes)].map((mode) => <Icon key={mode} name={modeIcon(mode)} filled size={20} />)
          ) : (
            <Icon name="commute" size={20} />
          )}
        </button>
        <h4 className={styles.cardTitle}>{option.title}</h4>
        {!flexible && chip}
        <Menu
          label={`Actions for ${option.title}`}
          items={[
            { id: "edit", label: "Change mode or title", icon: "edit", onSelect: onEdit },
            ...legBookingStatuses.map((s, i) => ({
              id: s.value,
              label: `Mark as ${s.label.toLowerCase()}`,
              disabled: s.value === option.bookingStatus,
              separated: i === 0,
              onSelect: () => onStatus(s.value),
            })),
            {
              id: "delete",
              label: "Delete Leg Option",
              icon: "delete",
              danger: true,
              separated: true,
              onSelect: onDelete,
            },
          ]}
        />
      </div>
      {/* Too long a chip to share the title's line. */}
      {flexible && <div>{chip}</div>}
      {children ?? (
        <>
          {summary && (
            <p className={styles.optionTimes}>
              <span className={styles.mono}>{summary.times}</span>
              <span className={`${styles.small} ${styles.muted}`}>
                {separated([
                  formatDuration(summary.minutes),
                  option.segments.length > 1 &&
                    `${option.segments.length - 1} change${option.segments.length > 2 ? "s" : ""}`,
                  option.price !== null && option.currency && formatMoney(option.price, option.currency),
                ])}
              </span>
            </p>
          )}
          {single ? (
            <Ticket segment={single} />
          ) : (
            option.segments.map((s) => <SegmentLine key={s.id} segment={s} />)
          )}
          <div className={styles.optionActions}>
            {alone && option.selected ? null : option.selected ? (
              <span className={styles.selectedTag}>
                <Icon name="check_circle" filled size={18} /> Selected
              </span>
            ) : (
              <Button busy={busy} onClick={onSelect} aria-label={`Select ${option.title}`}>
                Select
              </Button>
            )}
            <span className={styles.optionBooking}>
              {flexible ? (
                <Button variant="quiet" busy={deciding} onClick={onBookAfterAll}>
                  I want to book it after all
                </Button>
              ) : (
                option.selected &&
                (option.bookingStatus === "idea" || option.bookingStatus === "planned") && (
                  <Button variant="quiet" busy={deciding} onClick={onNoBooking}>
                    No booking needed
                  </Button>
                )
              )}
              {option.segments.length <= 1 && (
                <Button variant="quiet" icon={single && !flexible ? "edit" : "add"} onClick={onBook}>
                  {single && !flexible ? "Edit booking" : "Add booking"}
                </Button>
              )}
            </span>
          </div>
        </>
      )}
    </article>
  );
}

/** "Korail KTX 101 · Car 4 · Seat 12A · Ref X7Q2": what you need to find your seat. */
function Ticket({ segment: s }: { segment: Segment }) {
  const mono = (text: string | false | null) =>
    text && (
      <span key={text} className={styles.mono}>
        {text}
      </span>
    );
  const parts = [
    [s.carrier, s.number].filter(Boolean).join(" "),
    mono(s.coach && (/^\d/.test(s.coach) ? `Car ${s.coach}` : s.coach)),
    mono(s.seat && `Seat ${s.seat}`),
    mono(s.platform && `Platform ${s.platform}`),
    mono(s.bookingRef && `Ref ${s.bookingRef}`),
  ];
  if (!parts.some(Boolean)) return null;
  return (
    <p className={`${styles.small} ${styles.muted}`}>
      <Separated parts={parts} />
    </p>
  );
}

/** One of several Segments: its mode, times and ticket on one line. */
function SegmentLine({ segment: s }: { segment: Segment }) {
  const times = legSummary([s])!.times;
  return (
    <div className={styles.segmentLine}>
      <Icon name={modeIcon(s.mode)} size={18} label={s.mode} />
      <span className={styles.mono}>{times}</span>
      <span className={`${styles.small} ${styles.muted}`}>
        {s.fromName} → {s.toName}
      </span>
      <Ticket segment={s} />
    </div>
  );
}
