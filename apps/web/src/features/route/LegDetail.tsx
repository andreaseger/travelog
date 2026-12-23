import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { legOptionModes } from "@travelog/domain/rules";
import { Fragment, useState } from "react";
import { Button } from "../../components/Button.tsx";
import { SectionTitle } from "../../components/Labels.tsx";
import { StatusMark, type BookingStatus } from "../../components/StatusMark.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Menu } from "../../components/Menu.tsx";
import { Separated } from "../../components/Separated.tsx";
import { useToast } from "../../components/Toast.tsx";
import { type TripFixes, useTripFixes } from "../../data/fixes.ts";
import { transportIcons } from "../../design/tokens.ts";
import { legQuery, type LegOption, type RouteMutations, type Segment } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { PriceText } from "../PriceField.tsx";
import { BookingForm, legBookingStatuses, type LegPlace, NotesEditor, OptionEditForm } from "./forms.tsx";
import { formatDate, formatDuration } from "./format.ts";
import { ModeQuickAdd } from "./ModePicker.tsx";
import { stopName } from "./RouteTimeline.tsx";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { DetailHead } from "./StopDetail.tsx";
import { GoVia, StopoverCard } from "./GoVia.tsx";
import { legRoute, legSummary, rideEnds, ridesOfTodo, todoOwner } from "./timeline.ts";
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
    ...((option.fromStopoverId || option.toStopoverId) && {
      ride: { from: option.fromStopoverId, to: option.toStopoverId },
    }),
    segments: option.segments.map(
      ({ legOptionId: _l, position: _p, createdAt: _c, updatedAt: _u, ...s }) => s,
    ),
  });
}

export const LEG_NOTES_HINT = "Links, timetables, where to buy the ticket…";

/**
 * A Leg in the detail pane or the phone's sheet: its Leg Options, or, when it goes via Stopovers,
 * those of each ride with the Stopovers between them; where else it could go via; and its notes.
 * Everything else (several Segments, platforms) is on the Leg's All details page.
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
  const leg = useQuery(legQuery(tripId, legId));
  const fixes = useTripFixes(tripId);
  const summary = overview.legs.find((l) => l.id === legId);
  if (!summary) return null;

  const ends = [stopName(overview, summary.fromStopId), stopName(overview, summary.toStopId)] as const;
  const route = ends.join(" → ");
  const { stopovers, rides } = summary;
  const options = leg.data?.options ?? [];
  const generated = overview.todos.filter((t) => {
    const owner = todoOwner(overview, t);
    return owner?.type === "leg" && owner.id === legId;
  });
  const conflicts = generated.filter((t) => t.kind === "conflict");
  const travelDate = summary.selected?.segments[0]?.departDate ?? stopovers[0]?.date;
  const fromPlace = legPlace(overview, summary.fromStopId, "from");
  const toPlace = legPlace(overview, summary.toStopId, "to");
  /** Where a ride starts or ends, to book it. */
  const placeAt = (key: string | null, end: "from" | "to"): LegPlace => {
    const stopover = stopovers.find((s) => s.key === key);
    if (!stopover) return end === "from" ? fromPlace : toPlace;
    return { name: stopover.name, timeZone: toPlace.timeZone, date: stopover.date };
  };

  const pathOf = (span: Span) => rideEnds(summary, span, ends).join(" → ");
  const spans: Span[] = rides.map(({ from, to }) => ({ from, to }));
  /** The rides an option is for: the ids of stored Stopovers are their keys. */
  const spanOf = (option: LegOption): Span => {
    const known = (id: string | null) => (stopovers.some((s) => s.key === id) ? id : null);
    return { from: known(option.fromStopoverId), to: known(option.toStopoverId) };
  };
  /** "By JR Special Rapid, chosen for the whole Leg", for a ride that is part of more. */
  const sharedText = (span: Span) => {
    const ride = rides.find((r) => isSame(r, span) && r.shared);
    const option = ride && options.find((o) => o.id === ride.optionId);
    if (!option) return null;
    const all = spanOf(option);
    return `By ${option.title}, chosen for ${isSame(all, whole) ? "the whole Leg" : pathOf(all)}.`;
  };
  const optionsFor = (span: Span) => options.filter((o) => isSame(spanOf(o), span));
  const group = (span: Span) => (
    <LegOptions
      legId={legId}
      route={pathOf(span)}
      span={stopovers.length ? span : undefined}
      others={stopovers.length ? [whole, ...spans].map((s) => ({ span: s, route: pathOf(s) })) : []}
      options={optionsFor(span)}
      isConflict={conflicts.some((t) => ridesOfTodo(summary, t).some((ride) => covers(spans, span, ride)))}
      loading={leg.isPending}
      from={placeAt(span.from, "from")}
      to={placeAt(span.to, "to")}
      sharedText={sharedText(span)}
      fixes={fixes}
      mutations={mutations}
    />
  );
  /** What was chosen for several rides together: usually for the whole Leg, before it had a Stopover. */
  const shared = stopovers.length
    ? options
        .map(spanOf)
        .filter((span) => !spans.some((s) => isSame(s, span)))
        .filter((span, i, all) => all.findIndex((s) => isSame(s, span)) === i)
    : [];

  return (
    <div className={styles.pane}>
      {onClose && (
        <>
          <DetailHead label="Leg" onClose={onClose} />
          <h2 className={styles.h2}>{legRoute(summary, ends)}</h2>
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

      {stopovers.length === 0 && (
        <section className={styles.section} aria-label="Leg Options">
          <SectionTitle as="h3">Leg Options</SectionTitle>
          {group(whole)}
        </section>
      )}
      {shared.map((span) => (
        <section key={`${span.from} ${span.to}`} className={styles.section} aria-label={pathOf(span)}>
          <SectionTitle as="h3">{isSame(span, whole) ? "Whole Leg" : pathOf(span)}</SectionTitle>
          {group(span)}
        </section>
      ))}
      {stopovers.length > 0 &&
        spans.map((span, i) => {
          const stopover = stopovers[i];
          return (
            <Fragment key={span.from ?? "start"}>
              <section className={styles.section} aria-label={pathOf(span)}>
                <SectionTitle as="h3">{pathOf(span)}</SectionTitle>
                {group(span)}
              </section>
              {stopover && (
                <StopoverCard
                  tripId={tripId}
                  overview={overview}
                  leg={summary}
                  stopover={stopover}
                  busy={fixes.busy(`direct:${stopover.key}`)}
                  onDirect={() => fixes.goDirect(legId, stopover, route)}
                />
              )}
            </Fragment>
          );
        })}

      {summary.fromStopId && summary.toStopId && (
        <GoVia
          key={stopovers.length}
          tripId={tripId}
          overview={overview}
          leg={summary}
          fixes={fixes}
          route={route}
        />
      )}

      <section className={styles.section} aria-label="Notes about this Leg">
        <SectionTitle as="h3">Notes</SectionTitle>
        <NotesEditor
          label="Notes about this Leg"
          value={summary.notes}
          hint={LEG_NOTES_HINT}
          busy={mutations.updateLeg.isPending}
          onSave={(notes) => mutations.updateLeg.mutateAsync({ id: legId, notes })}
        />
      </section>

      <div className={styles.legFoot}>
        <Link to="/trips/$tripId/legs/$legId" params={{ tripId, legId }} className={styles.linkButton}>
          All details →
        </Link>
      </div>
    </div>
  );
}

/** Rides in a row, by the keys of the Stopovers they start and end at; null is the Leg's own Stop. */
type Span = { from: string | null; to: string | null };
const whole: Span = { from: null, to: null };
const isSame = (a: Span, b: Span) => a.from === b.from && a.to === b.to;
/** Whether a ride is one of those in `span`. */
function covers(rides: readonly Span[], span: Span, ride: Span) {
  const at = rides.findIndex((r) => isSame(r, ride));
  const first = rides.findIndex((r) => r.from === span.from);
  const last = rides.findIndex((r) => r.to === span.to);
  return first <= at && at <= last;
}

type OpenForm = { kind: "edit" | "booking"; optionId: string } | null;

/**
 * The Leg Options for a Leg or for one ride of it: one card each (mode, title, Booking Status, and
 * once booked its times, reference and seat), with Add booking for the usual single ride, or No
 * booking needed. Without a Leg Option, one tap on a mode makes one.
 */
function LegOptions({
  legId,
  route,
  span,
  others,
  options,
  isConflict,
  loading,
  from,
  to,
  sharedText,
  fixes,
  mutations,
}: {
  legId: string;
  /** "Onomichi → Hiroshima" */
  route: string;
  /** The rides they are for; left out on a Leg without Stopovers. */
  span?: Span;
  /** What a Leg Option could be for instead. */
  others: { span: Span; route: string }[];
  options: readonly LegOption[];
  isConflict: boolean;
  loading: boolean;
  from: LegPlace;
  to: LegPlace;
  /** Says that this ride is travelled with a Leg Option for several rides, if one is chosen. */
  sharedText: string | null;
  fixes: TripFixes;
  mutations: RouteMutations;
}) {
  const toast = useToast();
  const [form, setForm] = useState<OpenForm>(null);
  const [adding, setAdding] = useState(false);
  const isRide = !!span && !isSame(span, whole);
  const addOption = (mode: NonNullable<LegOption["mode"]>) =>
    mutations.createOption.mutate(
      { legId, mode, ...(options.length === 0 && { select: true }), ...(isRide && { ride: span }) },
      { onSuccess: () => setAdding(false) },
    );
  const deleteOption = (option: LegOption) =>
    mutations.deleteOption.mutate(option.id, {
      onSuccess: () =>
        toast.undoable(`${option.title} deleted`, () => restoreOption(mutations, legId, option)),
    });
  const { isPending, variables } = mutations.createOption;
  const isHere = (variables?.ride?.from ?? null) === (span?.from ?? null);
  const busyMode = isPending && isHere ? (variables?.mode ?? null) : null;
  const close = () => setForm(null);

  if (loading) return <p className={styles.muted}>Loading…</p>;
  if (options.length === 0 && sharedText && !adding)
    return (
      <div className={styles.rideShared}>
        <span className={styles.muted}>{sharedText}</span>
        <Button variant="text" onClick={() => setAdding(true)} aria-label={`Choose for ${route} alone`}>
          Choose for this Ride alone
        </Button>
      </div>
    );
  return (
    <>
      {options.length === 0 && (
        <ModeQuickAdd
          label={isRide ? `How do you travel ${route}?` : "How do you plan to travel?"}
          busy={busyMode}
          onPick={addOption}
        />
      )}
      {options.map((option) => {
        const open = form?.optionId === option.id ? form.kind : null;
        return (
          <OptionCard
            key={option.id}
            option={option}
            conflict={option.selected && isConflict}
            alone={options.length === 1}
            busy={mutations.selectOption.isPending && mutations.selectOption.variables === option.id}
            onSelect={() =>
              mutations.selectOption.mutate(option.id, {
                onSuccess: () => toast.show({ message: `${option.title} selected` }),
              })
            }
            onStatus={(bookingStatus) => mutations.updateOption.mutate({ id: option.id, bookingStatus })}
            deciding={fixes.busy(`status:${option.id}`)}
            onNoBooking={() => fixes.noBooking(option, route)}
            onBookAfterAll={() => fixes.bookAfterAll(option, route)}
            onEdit={() => setForm({ kind: "edit", optionId: option.id })}
            onBook={() => setForm({ kind: "booking", optionId: option.id })}
            onDelete={() => deleteOption(option)}
            moves={others
              .filter((o) => span && !isSame(o.span, span))
              .map((o) => ({
                label: isSame(o.span, whole) ? "Use for the whole Leg" : `Use only for ${o.route}`,
                onSelect: () =>
                  mutations.updateOption.mutate(
                    { id: option.id, ride: o.span },
                    {
                      onSuccess: () =>
                        toast.undoable(`${option.title} is for ${o.route} now`, () =>
                          mutations.updateOption.mutate({ id: option.id, ride: span! }),
                        ),
                    },
                  ),
              }))}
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
                from={from}
                to={to}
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
      {adding && options.length > 0 && (
        <div className={styles.addOption}>
          <ModeQuickAdd label="Another option by" busy={busyMode} onPick={addOption} />
          <Button variant="text" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </div>
      )}
      {options.length > 0 && !adding && (
        <div className={styles.moreOptions}>
          <Button
            variant="text"
            icon="add"
            aria-label={isRide ? `Another option for ${route}` : undefined}
            onClick={() => setAdding(true)}
          >
            Another option
          </Button>
        </div>
      )}
    </>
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
  moves,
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
  /** Making it the option for other rides of the Leg. */
  moves: { label: string; onSelect: () => void }[];
  children?: React.ReactNode;
}) {
  const summary = legSummary(option.segments);
  const modes = legOptionModes(option);
  const [only] = option.segments;
  const single = option.segments.length === 1 ? only : undefined;
  const chip = <StatusMark word status={(conflict ? "conflict" : option.bookingStatus) as BookingStatus} />;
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
            ...moves.map((move, i) => ({ id: `move${i}`, separated: i === 0, ...move })),
            {
              id: "delete",
              label: "Delete Leg Option",
              icon: "delete",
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
                <Separated
                  parts={[
                    formatDuration(summary.minutes),
                    option.segments.length > 1 &&
                      `${option.segments.length - 1} change${option.segments.length > 2 ? "s" : ""}`,
                    option.price !== null && option.currency && (
                      <PriceText key="price" price={option.price} currency={option.currency} />
                    ),
                  ]}
                />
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
                <Button variant="text" busy={deciding} onClick={onBookAfterAll}>
                  I want to book it after all
                </Button>
              ) : (
                option.selected &&
                (option.bookingStatus === "idea" || option.bookingStatus === "planned") && (
                  <Button variant="text" busy={deciding} onClick={onNoBooking}>
                    No booking needed
                  </Button>
                )
              )}
              {option.segments.length <= 1 && (
                <Button variant="text" icon={single && !flexible ? "edit" : "add"} onClick={onBook}>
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
