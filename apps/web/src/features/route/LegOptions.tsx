import { daysBetween, legOptionModes, SEGMENT_MODE_LABEL } from "@travelog/domain/rules";
import { Fragment, useState, type ReactNode } from "react";
import {
  Button,
  DetailForm,
  DetailSection,
  Icon,
  IconButton,
  Menu,
  Separated,
  separated,
  StatusMark,
  statusText,
  useToast,
  type BookingStatus,
} from "../../components/index.ts";
import type { TripFixes } from "../../data/fixes.ts";
import type { LegOption, RouteMutations, Segment } from "../../data/route.ts";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { PriceText } from "../PriceField.tsx";
import { BookingForm, legBookingStatuses, type LegPlace, OptionEditForm } from "./forms.tsx";
import { formatDuration, plural } from "./format.ts";
import { modeIcon, restoreOption } from "./legParts.ts";
import { ModeQuickAdd } from "./ModePicker.tsx";
import { legSummary } from "./timeline.ts";
import styles from "./LegOptions.module.css";

/** Rides in a row, by the keys of the Stopovers they start and end at; null is the Leg's own Stop. */
export type Span = { from: string | null; to: string | null };
export const wholeLeg: Span = { from: null, to: null };
export const isSameSpan = (a: Span, b: Span) => a.from === b.from && a.to === b.to;

/** The id of the part about a ride, by where it starts, for what leads to it. */
export const rideSection = (from: string | null | undefined) => `ride-${from ?? "start"}`;

/** Making a Leg Option the one for other rides of its Leg. */
export type RideMove = { label: string; onSelect: () => void };
/** Shows a Leg Option, given where the rides it is for start and end. */
export type RenderOption = (
  option: LegOption,
  place: { from: LegPlace; to: LegPlace; moves: RideMove[] },
) => ReactNode;

type OpenForm = { kind: "edit" | "booking"; optionId: string } | null;

/**
 * The Leg Options for a Leg or for one ride of it: the selected one in full, the others in short,
 * with Add booking for the usual single ride, or No booking needed. Without a Leg Option, one tap on
 * a mode makes one.
 */
export function LegOptions({
  tripId,
  legId,
  title,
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
  renderOption,
}: {
  tripId: string;
  legId: string;
  /** The heading over them, on a Leg with Stopovers. */
  title?: string;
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
  /** Shows a Leg Option in another way than in short. */
  renderOption?: RenderOption;
}) {
  const toast = useToast();
  const [form, setForm] = useState<OpenForm>(null);
  const [adding, setAdding] = useState(false);
  const isRide = !!span && !isSameSpan(span, wholeLeg);
  const label = title ? route : "Leg Options";
  const id = rideSection(span?.from);
  const addOption = (mode: NonNullable<LegOption["mode"]>) =>
    mutations.createOption.mutate(
      { legId, mode, ...(options.length === 0 && { select: true }), ...(isRide && { ride: span }) },
      { onSuccess: () => setAdding(false) },
    );
  const { isPending, variables } = mutations.createOption;
  const isHere = (variables?.ride?.from ?? null) === (span?.from ?? null);
  const busyMode = isPending && isHere ? (variables?.mode ?? null) : null;
  const close = () => setForm(null);

  const part = (option: LegOption, main: boolean) => {
    const moves: RideMove[] = others
      .filter((o) => span && !isSameSpan(o.span, span))
      .map((o) => ({
        label: isSameSpan(o.span, wholeLeg) ? "Use for the whole Leg" : `Use only for ${o.route}`,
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
      }));
    if (renderOption) return <Fragment key={option.id}>{renderOption(option, { from, to, moves })}</Fragment>;
    const open = form?.optionId === option.id ? form.kind : null;
    return (
      <OptionPart
        key={option.id}
        tripId={tripId}
        option={option}
        main={main}
        conflict={option.selected && isConflict}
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
        onDelete={() =>
          mutations.deleteOption.mutate(option.id, {
            onSuccess: () =>
              toast.undoable(`${option.title} deleted`, () => restoreOption(mutations, legId, option)),
          })
        }
        moves={moves}
      >
        {open === "edit" ? (
          <DetailForm title={`Edit ${option.title}`}>
            <OptionEditForm
              option={option}
              busy={mutations.updateOption.isPending}
              onSubmit={(patch) =>
                mutations.updateOption.mutateAsync({ id: option.id, ...patch }).then(close)
              }
              onCancel={close}
            />
          </DetailForm>
        ) : open === "booking" ? (
          <DetailForm title={`Booking for ${option.title}`}>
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
          </DetailForm>
        ) : undefined}
      </OptionPart>
    );
  };

  if (loading)
    return (
      <DetailSection id={id} title={title} label={label}>
        <p className={styles.muted}>Loading…</p>
      </DetailSection>
    );
  if (options.length === 0 && sharedText && !adding)
    return (
      <DetailSection id={id} title={title} label={label}>
        <p className={styles.muted}>{sharedText}</p>
        <div>
          <Button onClick={() => setAdding(true)} aria-label={`Choose for ${route} alone`}>
            Choose for this Ride alone
          </Button>
        </div>
      </DetailSection>
    );
  if (options.length === 0)
    return (
      <DetailSection id={id} title={title} label={label}>
        <ModeQuickAdd
          label={isRide ? `How do you travel ${route}?` : "How do you plan to travel?"}
          busy={busyMode}
          onPick={addOption}
        />
      </DetailSection>
    );

  const chosen = options.find((o) => o.selected);
  const rest = options.filter((o) => o !== chosen);
  const add = !adding && (
    <IconButton
      icon="add"
      label={isRide ? `Add another Leg Option for ${route}` : "Add another Leg Option"}
      onClick={() => setAdding(true)}
    />
  );
  const restLabel = !chosen
    ? "Choose a Leg Option"
    : rest.length > 1
      ? "Other Leg Options"
      : "Other Leg Option";
  const more = adding && (
    <>
      <ModeQuickAdd label="Another Leg Option by" busy={busyMode} onPick={addOption} />
      <div>
        <Button onClick={() => setAdding(false)}>Cancel</Button>
      </div>
    </>
  );
  if (title)
    return (
      <DetailSection id={id} title={title} label={label} action={add}>
        {chosen && part(chosen, false)}
        {rest.length > 0 && <p className={styles.muted}>{restLabel}</p>}
        {rest.map((o) => part(o, false))}
        {more}
      </DetailSection>
    );
  return (
    <section id={id} aria-label={label}>
      {chosen && <div className={styles.chosen}>{part(chosen, true)}</div>}
      <DetailSection>
        <div className={styles.restHead}>
          <p className={styles.muted}>{rest.length ? restLabel : "No other Leg Option"}</p>
          {add}
        </div>
        {rest.map((o) => part(o, false))}
        {more}
      </DetailSection>
    </section>
  );
}

/**
 * One Leg Option: its title, how certain it is, and when it has Segments their times, tickets and
 * seats. The selected one of a Leg (`main`) shows them as a timetable. `children` is the form that is
 * open, shown in place of all that.
 */
function OptionPart({
  tripId,
  option,
  main,
  conflict,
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
  tripId: string;
  option: LegOption;
  main: boolean;
  conflict: boolean;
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
  moves: RideMove[];
  children?: ReactNode;
}) {
  const { segments, title } = option;
  const summary = legSummary(segments);
  const modes = [...new Set(legOptionModes(option))];
  const status = (conflict ? "conflict" : option.bookingStatus) as BookingStatus;
  const flexible = option.bookingStatus === "noBooking";
  const isOpen = option.bookingStatus === "idea" || option.bookingStatus === "planned";
  const hasBooking = segments.length === 1 && !flexible;
  const changes = segments.length - 1;
  /** Each Segment has its own mode, changed on the All details page. */
  const isMixed = segments.length > 1;
  return (
    <article className={styles.option} aria-label={`${title}${option.selected ? ", selected" : ""}`}>
      <div className={styles.head}>
        {segments.length === 0 && (
          <span className={styles.modes}>
            {modes.length ? (
              modes.map((mode) => <Icon key={mode} name={modeIcon(mode)} size={20} />)
            ) : (
              <Icon name="commute" size={20} />
            )}
          </span>
        )}
        <h3 className={main ? styles.title : styles.shortTitle}>{title}</h3>
        {hasBooking ? (
          <IconButton icon="edit" label="Edit booking" onClick={onBook} />
        ) : (
          <IconButton
            icon="edit"
            label={`Change the ${isMixed ? "title" : "mode"} of ${title}`}
            onClick={onEdit}
          />
        )}
        <Menu
          label={`Actions for ${title}`}
          items={[
            {
              id: "edit",
              label: isMixed ? "Change title" : "Change mode or title",
              icon: "edit",
              onSelect: onEdit,
            },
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
      {children ?? (
        <>
          <p className={styles.status}>
            <StatusMark status={status}>
              <Separated
                parts={[
                  statusText[status],
                  !main && summary?.times,
                  summary && formatDuration(summary.minutes),
                  changes > 0 && plural(changes, "change"),
                  option.price !== null && option.currency && (
                    <PriceText key="price" price={option.price} currency={option.currency} />
                  ),
                ]}
              />
            </StatusMark>
          </p>
          {main
            ? segments.map((s) => <Timetable key={s.id} segment={s} firstDay={segments[0]!.departDate} />)
            : segments.map((s) => <Ticket key={s.id} segment={s} mode={segments.length > 1} />)}
          <div className={styles.actions}>
            {!option.selected && (
              <Button busy={busy} onClick={onSelect} aria-label={`Select ${title}`}>
                Select
              </Button>
            )}
            {segments.length <= 1 && !hasBooking && <Button onClick={onBook}>Add booking</Button>}
            {flexible ? (
              <Button variant="text" busy={deciding} onClick={onBookAfterAll}>
                I want to book it after all
              </Button>
            ) : (
              option.selected &&
              isOpen && (
                <Button variant="text" busy={deciding} onClick={onNoBooking}>
                  No booking needed
                </Button>
              )
            )}
          </div>
          <DocumentsSection
            tripId={tripId}
            ownerType="legOption"
            ownerId={option.id}
            name={title}
            inside
            onlyWithDocuments={!option.selected}
          />
        </>
      )}
    </article>
  );
}

/** "Korail KTX 101", "Car 4", "Seat 12A": what you need to find your seat. */
const seatParts = (s: Segment) => [
  s.coach && (/^\d/.test(s.coach) ? `Car ${s.coach}` : s.coach),
  s.seat && `Seat ${s.seat}`,
  s.platform && `Platform ${s.platform}`,
];
const carrier = (s: Segment) => [s.carrier, s.number].filter(Boolean).join(" ");

/** One Segment as a timetable: when and where it leaves, what it is, when and where it arrives. */
function Timetable({ segment: s, firstDay }: { segment: Segment; firstDay: string }) {
  const time = (at: string, date: string) => {
    const later = daysBetween(firstDay, date);
    return (
      <span className={styles.time}>
        {at}
        {later > 0 && <small> +{later}</small>}
      </span>
    );
  };
  return (
    <div className={styles.segment}>
      {time(s.departTime, s.departDate)}
      <span className={styles.place}>{s.fromName}</span>
      <span className={styles.modes}>
        <Icon name={modeIcon(s.mode)} size={20} label={SEGMENT_MODE_LABEL[s.mode]} />
      </span>
      <p className={styles.muted}>
        {separated([carrier(s), formatDuration(legSummary([s])!.minutes), ...seatParts(s)])}
        {s.bookingRef && (
          <>
            <br />
            Ref {s.bookingRef}
          </>
        )}
      </p>
      {time(s.arriveTime, s.arriveDate)}
      <span className={styles.place}>{s.toName}</span>
    </div>
  );
}

/** A Segment of an option in short, on one line; nothing when there is no more to say than its times. */
function Ticket({ segment: s, mode }: { segment: Segment; mode: boolean }) {
  const parts = [carrier(s), ...seatParts(s), s.bookingRef && `Ref ${s.bookingRef}`];
  if (!mode && !parts.some(Boolean)) return null;
  return (
    <p className={`${styles.muted} ${styles.ticket}`}>
      {mode && <Icon name={modeIcon(s.mode)} size={18} label={SEGMENT_MODE_LABEL[s.mode]} />}
      <span>{separated([mode && legSummary([s])!.times, ...parts])}</span>
    </p>
  );
}
