import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { legOptionModes, SEGMENT_MODE_LABEL } from "@travelog/domain/rules";
import { useState } from "react";
import { Button } from "../../components/Button.tsx";
import { SectionTitle } from "../../components/Labels.tsx";
import { StatusMark, type BookingStatus } from "../../components/StatusMark.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { EmptyState } from "../../components/EmptyState.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useToast } from "../../components/Toast.tsx";
import {
  legQuery,
  type LegOption,
  type RouteMutations,
  type Segment,
  useRouteMutations,
} from "../../data/route.ts";
import { type Overview, useOverview } from "../../data/trip.ts";
import { TripFrame } from "../TripFrame.tsx";
import { legOptionCurrency } from "../price.ts";
import { PriceText } from "../PriceField.tsx";
import { NotesEditor, OptionEditForm, SegmentForm, type SegmentFormValues } from "./forms.tsx";
import { formatDate, formatDuration } from "./format.ts";
import { LEG_NOTES_HINT, legPlace, modeIcon, restoreOption } from "./LegDetail.tsx";
import { ModeQuickAdd } from "./ModePicker.tsx";
import { stopName } from "./RouteTimeline.tsx";
import { legRoute, legSummary, rideEnds } from "./timeline.ts";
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summary = overview?.legs.find((l) => l.id === legId);
  const title =
    overview && summary
      ? legRoute(summary, [stopName(overview, summary.fromStopId), stopName(overview, summary.toStopId)])
      : "Leg";

  let content: React.ReactNode;
  if (!overview || leg.isPending) content = <p className={styles.muted}>Loading…</p>;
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
    content = (
      <>
        {options.map((option) => (
          <OptionSection
            key={option.id}
            overview={overview}
            legId={legId}
            fromStopId={summary.fromStopId}
            toStopId={summary.toStopId}
            option={option}
            mutations={mutations}
          />
        ))}
        <ModeQuickAdd
          label={options.length ? "Add another Leg Option by" : "How do you plan to travel?"}
          busy={mutations.createOption.isPending ? (mutations.createOption.variables?.mode ?? null) : null}
          onPick={(mode) =>
            mutations.createOption.mutate({ legId, mode, ...(options.length === 0 && { select: true }) })
          }
        />
        <section className={styles.section} aria-label="Notes about this Leg">
          <SectionTitle as="h2">Notes</SectionTitle>
          <NotesEditor
            label="Notes about this Leg"
            value={leg.data.notes}
            hint={LEG_NOTES_HINT}
            busy={mutations.updateLeg.isPending}
            onSave={(notes) => mutations.updateLeg.mutateAsync({ id: legId, notes })}
          />
        </section>
        <div className={styles.actions}>
          <Button variant="danger" icon="delete" onClick={() => setConfirmDelete(true)}>
            Delete Leg
          </Button>
        </div>
        <Dialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title={`Delete the Leg ${title}?`}
          actions={
            <>
              <Button variant="text" onClick={() => setConfirmDelete(false)}>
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

  const page = (
    <div className={styles.legPage}>
      <div className={styles.legPageHead}>
        <Link
          to="/trips/$tripId/route"
          params={{ tripId }}
          search={{ leg: legId }}
          className={styles.linkButton}
        >
          ← Route
        </Link>
        <h1 className={styles.h1}>{title}</h1>
        {summary?.selected?.segments[0] && (
          <p className={`${styles.muted} ${styles.mono}`}>
            {formatDate(summary.selected.segments[0].departDate)}
          </p>
        )}
      </div>
      {content}
    </div>
  );
  return (
    <TripFrame
      tripId={tripId}
      view="route"
      crumbs={[{ label: title }]}
      listLabel={`Leg ${title}`}
      list={page}
      phone={{ tab: "route", title, content: page }}
    />
  );
}

type Form = { kind: "option" } | { kind: "segment"; id: string | null } | null;

/** One Leg Option: its fields, then each Segment in full, and a way to add another. */
function OptionSection({
  overview,
  legId,
  fromStopId,
  toStopId,
  option,
  mutations,
}: {
  overview: Overview;
  legId: string;
  fromStopId: string | null;
  toStopId: string | null;
  option: LegOption;
  mutations: RouteMutations;
}) {
  const toast = useToast();
  const [form, setForm] = useState<Form>(null);
  const close = () => setForm(null);
  const modes = [...new Set(legOptionModes(option))];
  const leg = overview.legs.find((l) => l.id === legId);
  /** The rides it is for, on a Leg with Stopovers. */
  const rides =
    leg?.stopovers.length &&
    (option.fromStopoverId || option.toStopoverId
      ? rideEnds(leg, { from: option.fromStopoverId, to: option.toStopoverId }, [
          stopName(overview, fromStopId),
          stopName(overview, toStopId),
        ]).join(" → ")
      : "The whole Leg");
  const summary = legSummary(option.segments);
  const from = legPlace(overview, fromStopId, "from");
  const to = legPlace(overview, toStopId, "to");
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
    <section
      className={styles.legOption}
      aria-label={`Leg Option ${option.title}`}
      data-selected={option.selected || undefined}
    >
      <div className={styles.optionHead}>
        <span className={styles.modeTile} aria-hidden="true">
          {modes.length ? (
            modes.map((m) => <Icon key={m} name={modeIcon(m)} filled size={20} />)
          ) : (
            <Icon name="commute" size={20} />
          )}
        </span>
        <h2 className={`${styles.h3} ${styles.optionTitle}`}>{option.title}</h2>
        <StatusMark word status={option.bookingStatus as BookingStatus} />
      </div>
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
        <>
          <dl className={styles.fields}>
            <Field label="Mode">
              {option.mode ? SEGMENT_MODE_LABEL[option.mode] : "None: its Segments say"}
            </Field>
            {rides && <Field label="For">{rides}</Field>}
            {summary && (
              <Field label="Times" mono>
                {summary.times} · {formatDuration(summary.minutes)}
              </Field>
            )}
            {option.price !== null && option.currency && (
              <Field label="Price" mono>
                <PriceText price={option.price} currency={option.currency} />
              </Field>
            )}
            {option.notes && <Field label="Notes">{option.notes}</Field>}
          </dl>
          <div className={styles.actions}>
            {option.selected ? (
              <span className={styles.selectedTag}>
                <Icon name="check_circle" filled size={18} /> Selected
              </span>
            ) : (
              <Button
                busy={mutations.selectOption.isPending && mutations.selectOption.variables === option.id}
                onClick={() => mutations.selectOption.mutate(option.id)}
                aria-label={`Select ${option.title}`}
              >
                Select
              </Button>
            )}
            <Button icon="edit" onClick={() => setForm({ kind: "option" })}>
              Edit Leg Option
            </Button>
            <Button
              variant="danger"
              icon="delete"
              onClick={() =>
                mutations.deleteOption.mutate(option.id, {
                  onSuccess: () =>
                    toast.undoable(`${option.title} deleted`, () => restoreOption(mutations, legId, option)),
                })
              }
            >
              Delete
            </Button>
          </div>
        </>
      )}

      <SectionTitle as="h3">Segments</SectionTitle>
      {option.segments.length === 0 && form?.kind !== "segment" && (
        <p className={`${styles.small} ${styles.muted}`}>
          None yet: add one per ride, with a Stopover between two.
        </p>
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
      {form?.kind === "segment" && form.id === null ? (
        <SegmentForm
          defaults={nextDefaults}
          destinations={destinations}
          busy={mutations.createSegment.isPending}
          onSubmit={saveSegment(null)}
          onCancel={close}
        />
      ) : (
        <div className={styles.actions}>
          <Button variant="text" icon="add" onClick={() => setForm({ kind: "segment", id: null })}>
            Add a Segment
          </Button>
        </div>
      )}
    </section>
  );
}

function Field({ label, mono, children }: { label: string; mono?: boolean; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={mono ? styles.mono : undefined}>{children}</dd>
    </>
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
    <article className={styles.segmentCard} aria-label={`Segment ${index + 1}`}>
      <div className={styles.optionHead}>
        <Icon name={modeIcon(s.mode)} size={20} />
        <h4 className={`${styles.cardTitle} ${styles.optionTitle}`}>
          {[s.carrier, s.number].filter(Boolean).join(" ") || SEGMENT_MODE_LABEL[s.mode]}
        </h4>
      </div>
      <dl className={styles.fields}>
        <Field label="Mode">{SEGMENT_MODE_LABEL[s.mode]}</Field>
        <Field label="Depart" mono>
          {formatDate(s.departDate)} {s.departTime} · {s.departTz}
        </Field>
        <Field label="From">{end(s.fromName, s.fromCode)}</Field>
        <Field label="Arrive" mono>
          {formatDate(s.arriveDate)} {s.arriveTime} · {s.arriveTz}
        </Field>
        <Field label="To">{end(s.toName, s.toCode)}</Field>
        {s.carrier && <Field label="Carrier">{s.carrier}</Field>}
        {s.number && (
          <Field label="Number" mono>
            {s.number}
          </Field>
        )}
        {s.bookingRef && (
          <Field label="Booking reference" mono>
            {s.bookingRef}
          </Field>
        )}
        {s.seat && (
          <Field label="Seat" mono>
            {s.seat}
          </Field>
        )}
        {s.coach && (
          <Field label="Coach" mono>
            {s.coach}
          </Field>
        )}
        {s.platform && (
          <Field label="Platform" mono>
            {s.platform}
          </Field>
        )}
        {stopover && <Field label="Stopover after it">{stopover}</Field>}
        {s.notes && <Field label="Notes">{s.notes}</Field>}
      </dl>
      <div className={styles.actions}>
        <Button variant="text" icon="edit" onClick={onEdit} aria-label={`Edit Segment ${index + 1}`}>
          Edit
        </Button>
        <Button variant="text" icon="delete" onClick={onDelete} aria-label={`Delete Segment ${index + 1}`}>
          Delete
        </Button>
      </div>
    </article>
  );
}
