import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { SEGMENT_MODE_LABEL } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import {
  Button,
  DetailHead,
  Details,
  DetailSection,
  Dialog,
  EmptyState,
  Facts,
  Icon,
  IconButton,
  Loading,
  Menu,
  separated,
  StatusMark,
  statusText,
  useToast,
  type BookingStatus,
} from "../../components/index.ts";
import {
  legQuery,
  type LegOption,
  type RouteMutations,
  type Segment,
  useRouteMutations,
} from "../../data/route.ts";
import { useTripFixes } from "../../data/fixes.ts";
import { type Overview, useOverview } from "../../data/trip.ts";
import { TripFrame } from "../TripFrame.tsx";
import { legOptionCurrency } from "../price.ts";
import { PriceText } from "../PriceField.tsx";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { NotesEditor } from "../NotesEditor.tsx";
import { type LegPlace, OptionEditForm, SegmentForm, type SegmentFormValues } from "./forms.tsx";
import { formatDate, formatDuration } from "./format.ts";
import { LEG_NOTES_HINT, legPlace, modeIcon, restoreOption } from "./legParts.ts";
import type { RideMove } from "./LegOptions.tsx";
import { LegRides } from "./LegRides.tsx";
import { ModeQuickAdd } from "./ModePicker.tsx";
import { stopName } from "./RouteTimeline.tsx";
import { clockWords, legClock, legRoute, legSummary, todoOwner } from "./timeline.ts";
import styles from "./Route.module.css";

/**
 * Everything about one Leg on a page of its own: every Leg Option with all its fields, every
 * Segment with all of its (codes, platform, coach, Stopover, notes), Segments added one by one for
 * Stopovers and changes of mode, the Leg's notes, and deleting it. The Route's Leg pane keeps to
 * the usual case; agents' extra fields are seen and fixed here.
 */
export function LegPage({ tripId, legId }: { tripId: string; legId: string }) {
  const overview = useOverview(tripId).data;
  const leg = useQuery(legQuery(tripId, legId));
  const mutations = useRouteMutations(tripId);
  const navigate = useNavigate();
  const fixes = useTripFixes(tripId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summary = overview?.legs.find((l) => l.id === legId);
  const title =
    overview && summary
      ? legRoute(summary, [stopName(overview, summary.fromStopId), stopName(overview, summary.toStopId)])
      : "Leg";

  let content: React.ReactNode;
  if (!overview || leg.isPending) content = <Loading />;
  else if (!summary || !leg.data)
    content = (
      <EmptyState title="This Leg is gone">
        It was deleted, or its Stops were.{" "}
        <Link to="/trips/$tripId/route" params={{ tripId }} className={styles.linkButton}>
          Back to the Route
        </Link>
      </EmptyState>
    );
  else {
    const options = leg.data.options;
    const conflicts = overview.todos.filter(
      (t) => t.kind === "conflict" && todoOwner(overview, t)?.id === legId,
    );
    content = (
      <>
        {summary.stopovers.length > 0 ? (
          <LegRides
            tripId={tripId}
            overview={overview}
            leg={summary}
            options={options}
            loading={false}
            conflicts={conflicts}
            fixes={fixes}
            mutations={mutations}
            renderOption={(option, place) => (
              <OptionSection
                tripId={tripId}
                overview={overview}
                legId={legId}
                option={option}
                mutations={mutations}
                {...place}
              />
            )}
          />
        ) : (
          options.map((option) => (
            <OptionSection
              key={option.id}
              tripId={tripId}
              overview={overview}
              legId={legId}
              option={option}
              mutations={mutations}
              from={legPlace(overview, summary.fromStopId, "from")}
              to={legPlace(overview, summary.toStopId, "to")}
            />
          ))
        )}
        {summary.stopovers.length === 0 && (
          <DetailSection label="New Leg Option">
            <ModeQuickAdd
              label={options.length ? "Add another Leg Option by" : "How do you plan to travel?"}
              busy={
                mutations.createOption.isPending ? (mutations.createOption.variables?.mode ?? null) : null
              }
              onPick={(mode) =>
                mutations.createOption.mutate({ legId, mode, ...(options.length === 0 && { select: true }) })
              }
            />
          </DetailSection>
        )}
        <NotesEditor
          label="Notes about this Leg"
          value={leg.data.notes}
          hint={LEG_NOTES_HINT}
          busy={mutations.updateLeg.isPending}
          onSave={(notes) => mutations.updateLeg.mutateAsync({ id: legId, notes })}
        />
        <Dialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title={`Delete the Leg ${title}?`}
          actions={
            <>
              <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
              <Button
                variant="danger"
                busy={mutations.deleteLeg.isPending}
                onClick={() =>
                  mutations.deleteLeg.mutate(legId, {
                    onSuccess: () => {
                      setConfirmDelete(false);
                      void navigate({ to: "/trips/$tripId/route", params: { tripId } });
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
            {options.length === 0
              ? "It has no Leg Option yet."
              : options.length === 1
                ? "Its Leg Option and its Segments go too."
                : `Its ${options.length} Leg Options and their Segments go too.`}
          </p>
        </Dialog>
      </>
    );
  }

  const departs = summary?.selected?.segments[0]?.departDate;
  const page = (
    <div className={styles.legPage}>
      <div className={styles.back}>
        <Link
          to="/trips/$tripId/route"
          params={{ tripId }}
          search={{ leg: legId }}
          className={styles.allDetails}
        >
          <Icon name="arrow_back" size={20} />
          Route
        </Link>
      </div>
      <Details>
        <DetailHead
          kind={separated(["Leg", departs && formatDate(departs)])}
          title={title}
          meta={(overview && summary && clockWords(legClock(overview, summary))) || undefined}
          as="h1"
          actions={
            leg.data && (
              <Menu
                label="Actions for this Leg"
                items={[
                  {
                    id: "delete",
                    label: "Delete Leg",
                    icon: "delete",
                    onSelect: () => setConfirmDelete(true),
                  },
                ]}
              />
            )
          }
        />
        {content}
      </Details>
    </div>
  );
  return (
    <TripFrame
      tripId={tripId}
      listLabel={`Leg ${title}`}
      list={page}
      phone={{ tab: "route", title, content: page }}
    />
  );
}

type Form = { kind: "option" } | { kind: "segment"; id: string | null } | null;

/**
 * One Leg Option: its fields, then each Segment in full, and a way to add another. With `moves` it
 * stands under the ride it is for.
 */
function OptionSection({
  tripId,
  overview,
  legId,
  option,
  mutations,
  from,
  to,
  moves,
}: {
  tripId: string;
  overview: Overview;
  legId: string;
  option: LegOption;
  mutations: RouteMutations;
  /** Where what it is for starts and ends. */
  from: LegPlace;
  to: LegPlace;
  moves?: RideMove[];
}) {
  const toast = useToast();
  const [form, setForm] = useState<Form>(null);
  const close = () => setForm(null);
  const summary = legSummary(option.segments);
  const last = option.segments.at(-1);
  // A Segment added after others starts where the last one ended.
  const nextDefaults = {
    mode: option.mode ?? last?.mode ?? "train",
    from: last ? { name: last.toName, timeZone: last.arriveTz, date: last.arriveDate } : from,
    to,
  };
  const destinations = overview.destinations.map((d) => ({ id: d.id, name: d.name }));
  const saveSegment = (id: string | null) => (values: SegmentFormValues) =>
    (id
      ? mutations.updateSegment.mutateAsync({ id, ...values })
      : mutations.createSegment.mutateAsync({ optionId: option.id, ...values })
    ).then(close);

  return (
    <OptionFrame
      title={option.title}
      inRide={!!moves}
      action={
        <span className={styles.icons}>
          <IconButton icon="edit" label="Edit Leg Option" onClick={() => setForm({ kind: "option" })} />
          <Menu
            label={`Actions for ${option.title}`}
            items={[
              ...(moves ?? []).map((move, i) => ({ id: `move${i}`, ...move })),
              {
                id: "delete",
                label: "Delete Leg Option",
                icon: "delete",
                separated: !!moves?.length,
                onSelect: () =>
                  mutations.deleteOption.mutate(option.id, {
                    onSuccess: () =>
                      toast.undoable(`${option.title} deleted`, () =>
                        restoreOption(mutations, legId, option),
                      ),
                  }),
              },
            ]}
          />
        </span>
      }
    >
      <p className={styles.statusLine}>
        <StatusMark status={option.bookingStatus as BookingStatus}>
          {separated([statusText[option.bookingStatus as BookingStatus], option.selected && "Selected"])}
        </StatusMark>
        {!option.selected && (
          <Button
            busy={mutations.selectOption.isPending && mutations.selectOption.variables === option.id}
            onClick={() => mutations.selectOption.mutate(option.id)}
            aria-label={`Select ${option.title}`}
          >
            Select
          </Button>
        )}
      </p>
      {form?.kind === "option" ? (
        <OptionEditForm
          option={option}
          currency={legOptionCurrency(overview, legId, option)}
          full
          busy={mutations.updateOption.isPending}
          onSubmit={(patch) => mutations.updateOption.mutateAsync({ id: option.id, ...patch }).then(close)}
          onCancel={close}
        />
      ) : (
        <div className={styles.facts}>
          <Facts
            facts={[
              // Its Segments say how they are travelled.
              option.segments.length === 0 && {
                label: "Mode",
                value: option.mode ? SEGMENT_MODE_LABEL[option.mode] : "Not chosen yet",
              },
              summary && {
                label: "Times",
                value: separated([summary.times, formatDuration(summary.minutes)]),
              },
              option.price !== null &&
                !!option.currency && {
                  label: "Price",
                  value: <PriceText price={option.price} currency={option.currency} />,
                },
              option.notes && {
                label: "Notes",
                value: <span className={styles.preLine}>{option.notes}</span>,
              },
            ]}
          />
        </div>
      )}

      <div className={styles.segmentsHead}>
        <h4>Segments</h4>
        {form?.kind !== "segment" && (
          <IconButton
            icon="add"
            label="Add a Segment"
            onClick={() => setForm({ kind: "segment", id: null })}
          />
        )}
      </div>
      {option.segments.length === 0 && form?.kind !== "segment" && (
        <p className={styles.quiet}>None yet: add one per ride, with a Stopover between two.</p>
      )}
      {option.segments.map((s, i) =>
        form?.kind === "segment" && form.id === s.id ? (
          <SegmentForm
            key={s.id}
            segment={s}
            defaults={nextDefaults}
            destinations={destinations}
            busy={mutations.updateSegment.isPending}
            onSubmit={saveSegment(s.id)}
            onCancel={close}
          />
        ) : (
          <SegmentFields
            key={s.id}
            index={i}
            segment={s}
            stopover={overview.destinations.find((d) => d.id === s.stopoverDestinationId)?.name}
            onEdit={() => setForm({ kind: "segment", id: s.id })}
            onDelete={() =>
              mutations.deleteSegment.mutate(s.id, {
                onSuccess: () =>
                  toast.undoable(`Segment ${i + 1} deleted`, () => {
                    const { legOptionId, createdAt: _c, updatedAt: _u, ...fields } = s;
                    mutations.createSegment.mutate({ optionId: legOptionId, ...fields });
                  }),
              })
            }
          />
        ),
      )}
      {form?.kind === "segment" && form.id === null && (
        <SegmentForm
          defaults={nextDefaults}
          destinations={destinations}
          busy={mutations.createSegment.isPending}
          onSubmit={saveSegment(null)}
          onCancel={close}
        />
      )}
      <DocumentsSection
        tripId={tripId}
        ownerType="legOption"
        ownerId={option.id}
        name={option.title}
        inside
      />
    </OptionFrame>
  );
}

/** A part of the page of its own, or under the heading of a ride. */
function OptionFrame({
  title,
  inRide,
  action,
  children,
}: {
  title: string;
  inRide: boolean;
  action: ReactNode;
  children: ReactNode;
}) {
  const label = `Leg Option ${title}`;
  if (!inRide)
    return (
      <DetailSection title={title} label={label} action={action}>
        {children}
      </DetailSection>
    );
  return (
    <section className={styles.rideOption} aria-label={label}>
      <div className={styles.segmentsHead}>
        <h4>{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Every field a Segment has, the empty ones left out. */
function SegmentFields({
  index,
  segment: s,
  stopover,
  onEdit,
  onDelete,
}: {
  index: number;
  segment: Segment;
  stopover?: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const end = (name: string, code: string | null) => (code ? `${name} (${code})` : name);
  return (
    <article className={styles.facts} aria-label={`Segment ${index + 1}`}>
      <div className={styles.segmentsHead}>
        <Icon name={modeIcon(s.mode)} size={20} />
        <h5>{[s.carrier, s.number].filter(Boolean).join(" ") || SEGMENT_MODE_LABEL[s.mode]}</h5>
        <IconButton icon="edit" label={`Edit Segment ${index + 1}`} onClick={onEdit} />
        <Menu
          label={`Actions for Segment ${index + 1}`}
          items={[{ id: "delete", label: "Delete Segment", icon: "delete", onSelect: onDelete }]}
        />
      </div>
      <Facts
        facts={[
          { label: "Mode", value: SEGMENT_MODE_LABEL[s.mode] },
          { label: "Depart", value: separated([`${formatDate(s.departDate)} ${s.departTime}`, s.departTz]) },
          { label: "From", value: end(s.fromName, s.fromCode) },
          { label: "Arrive", value: separated([`${formatDate(s.arriveDate)} ${s.arriveTime}`, s.arriveTz]) },
          { label: "To", value: end(s.toName, s.toCode) },
          s.carrier && { label: "Carrier", value: s.carrier },
          s.number && { label: "Number", value: s.number },
          s.bookingRef && { label: "Booking reference", value: s.bookingRef },
          s.seat && { label: "Seat", value: s.seat },
          s.coach && { label: "Coach", value: s.coach },
          s.platform && { label: "Platform", value: s.platform },
          stopover && { label: "Stopover after it", value: stopover },
          s.notes && { label: "Notes", value: <span className={styles.preLine}>{s.notes}</span> },
        ]}
      />
    </article>
  );
}
