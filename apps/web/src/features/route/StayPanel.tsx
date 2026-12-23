import { useQuery } from "@tanstack/react-query";
import { daysBetween } from "@travelog/domain/rules";
import { useState } from "react";
import {
  Button,
  CopyButton,
  DetailActions,
  DetailForm,
  DetailHead,
  Details,
  DetailSection,
  Facts,
  LinkButton,
  Loading,
  MarkShape,
  PaneHead,
  Segmented,
  Sheet,
  useReturnFocus,
  useToast,
} from "../../components/index.ts";
import { usePlaceDetails } from "../../data/places.ts";
import { stopQuery, useRouteMutations, type RouteMutations, type Stay } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { bareLink, sourceCredit } from "../board/IdeaDetail.tsx";
import { hasPlace } from "../board/logic.ts";
import { ShowDriver } from "../day/ShowDriver.tsx";
import { stayLocalName } from "../localName.ts";
import { destinationOfStop } from "../nearness.ts";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { NotesEditor } from "../NotesEditor.tsx";
import { PriceText } from "../PriceField.tsx";
import todoStyles from "../TodoRow.module.css";
import { bookingStatuses, StayForm } from "./forms.tsx";
import { formatDate, formatMoney, plural } from "./format.ts";
import { GeneratedTodo } from "./GeneratedTodo.tsx";
import routeStyles from "./Route.module.css";
import styles from "./Stay.module.css";

type Stop = Overview["stops"][number];

/** The open Stay as the address has it: its id, or "new" for the form that adds one. */
export type OpenStay = string;

/** The Stop a Stay is at. On a Travel Day that can be another than the one shown. */
export const stopOfStay = (overview: Overview, stayId: string | null | undefined): Stop | undefined =>
  overview.stops.find((s) => s.stays.some((stay) => stay.id === stayId));

/** Its name, for the phone's sheet. */
export const stayTitle = (overview: Overview, open: OpenStay) =>
  stopOfStay(overview, open)?.stays.find((s) => s.id === open)?.name ?? "New Stay";

type Shared = {
  tripId: string;
  overview: Overview;
  mutations: RouteMutations;
  onClose: () => void;
  /** Inside the details of its Stop: the way back to them. */
  onBack?: () => void;
};

/**
 * Everything about one Stay, or the form for a new one, as a detail pane or the phone's sheet: the
 * same on the Route, in the Stop view, on Today and in Out now.
 */
export function StayPanel({
  open,
  stop,
  pickDates = false,
  onDatesDone,
  onOpen,
  ...shared
}: Shared & {
  open: OpenStay;
  /** Where a new Stay goes. */
  stop?: Stop;
  /** Opens with the form and its calendar, to change the dates. */
  pickDates?: boolean;
  /** That form was saved or closed. */
  onDatesDone?: () => void;
  /** A new Stay was saved, to show its details. */
  onOpen?: (stayId: string) => void;
}) {
  useReturnFocus(open);
  const at = open === "new" ? stop : stopOfStay(shared.overview, open);
  if (!at) return null;
  if (open === "new") return <NewStay {...shared} stop={at} onOpen={onOpen} />;
  return (
    <StayDetail
      key={open}
      {...shared}
      stop={at}
      stayId={open}
      pickDates={pickDates}
      onDatesDone={onDatesDone}
    />
  );
}

/** The Stay's details on the phone's Today and Out now, over the screen. */
export function StaySheet({
  tripId,
  overview,
  open,
  onClose,
}: {
  tripId: string;
  overview: Overview;
  open: OpenStay | null;
  onClose: () => void;
}) {
  const mutations = useRouteMutations(tripId);
  // Deleted meanwhile, also from another device: nothing to show.
  const shown = open && stopOfStay(overview, open) ? open : null;
  return (
    <Sheet bare open={!!shown} onClose={onClose} title={shown ? stayTitle(overview, shown) : ""}>
      {shown && (
        <StayPanel tripId={tripId} overview={overview} mutations={mutations} open={shown} onClose={onClose} />
      )}
    </Sheet>
  );
}

/** What the Stay form needs to know about its Stop. */
function formProps(tripId: string, overview: Overview, stop: Stop) {
  const { id, name, currency } = destinationOfStop(overview, stop);
  return { stop: { ...stop, name }, currency, search: { tripId, destinationId: id } };
}

function NewStay({
  tripId,
  overview,
  mutations,
  stop,
  onOpen,
  onBack,
  onClose,
}: Shared & { stop: Stop; onOpen?: (stayId: string) => void }) {
  return (
    <Details>
      <PaneHead title="New Stay" onClose={onClose} />
      <div className={routeStyles.formPane}>
        <StayForm
          {...formProps(tripId, overview, stop)}
          busy={mutations.createStay.isPending}
          onSubmit={async (values) => {
            const id = crypto.randomUUID();
            await mutations.createStay.mutateAsync({ ...values, id, stopId: stop.id });
            onOpen?.(id);
          }}
          onCancel={onBack ?? onClose}
        />
      </div>
    </Details>
  );
}

function StayDetail({
  tripId,
  overview,
  mutations,
  stop,
  stayId,
  pickDates,
  onDatesDone,
  onBack,
  onClose,
}: Shared & { stop: Stop; stayId: string; pickDates: boolean; onDatesDone?: () => void }) {
  const query = useQuery(stopQuery(tripId, stop.id));
  const [form, setForm] = useState<"all" | "dates" | null>(null);
  const editing = form ?? (pickDates ? "dates" : null);
  const closeForm = () => {
    setForm(null);
    if (pickDates) onDatesDone?.();
  };

  const summary = stop.stays.find((s) => s.id === stayId)!;
  const stay = query.data?.stays.find((s) => s.id === stayId);
  const destination = destinationOfStop(overview, stop);
  const nights = daysBetween(summary.checkInDate, summary.checkOutDate);
  const { lang } = destination;
  const place = usePlaceDetails(stay?.placeRef ?? null).data;
  // A Stay keeps no local name; what its place is called there comes from the place's source.
  const there = usePlaceDetails((lang && !lang.startsWith("en") && stay?.placeRef) || null, lang).data;
  const localName = there && ![stay?.name, place?.name].includes(there.name) ? there.name : null;

  const conflicts = overview.todos.filter((t) => t.kind === "conflict" && t.link.id === stayId);

  return (
    <Details>
      <DetailHead
        icon="bed"
        kind={`Stay · ${plural(nights, "night")} in ${destination.name}`}
        title={summary.name}
        local={stayLocalName(overview, localName, lang)}
        back={onBack && { label: `Back to ${destination.name}`, onClick: onBack }}
        onClose={onClose}
      />
      {conflicts.length > 0 && (
        <DetailSection title="Conflict">
          <ul className={todoStyles.list}>
            {conflicts.map((todo) => (
              <GeneratedTodo
                key={todo.key}
                tripId={tripId}
                overview={overview}
                todo={todo}
                here
                // All it can open from here is this Stay's dates.
                onOpen={() => setForm("dates")}
              />
            ))}
          </ul>
        </DetailSection>
      )}
      {stay ? (
        <StayFacts
          tripId={tripId}
          stay={stay}
          nights={nights}
          address={stay.address ?? place?.address ?? null}
          place={place}
          driver={{ localName, lang, address: stay.address ?? there?.address ?? place?.address }}
          mutations={mutations}
          onEdit={() => setForm("all")}
          onDeleted={onClose}
        />
      ) : (
        <DetailSection label="Booking">
          {query.isError || query.fetchStatus === "paused" ? (
            <p className={routeStyles.quiet}>
              The rest wasn't saved for offline use. It loads when you're back online.
            </p>
          ) : (
            <Loading label="Loading the Stay…" />
          )}
        </DetailSection>
      )}
      {stay && editing && (
        <DetailForm title="Edit Stay">
          <StayForm
            {...formProps(tripId, overview, stop)}
            stay={stay}
            pickDates={editing === "dates"}
            busy={mutations.updateStay.isPending}
            onSubmit={(values) =>
              mutations.updateStay.mutateAsync({ id: stay.id, ...values }).then(closeForm)
            }
            onCancel={closeForm}
          />
        </DetailForm>
      )}
    </Details>
  );
}

/** Status, dates, booking, contact, Documents, notes and what to do with it. What isn't known has no row. */
function StayFacts({
  tripId,
  stay,
  nights,
  address,
  place,
  driver,
  mutations,
  onEdit,
  onDeleted,
}: {
  tripId: string;
  stay: Stay;
  nights: number;
  address: string | null;
  place: ReturnType<typeof usePlaceDetails>["data"];
  driver: { localName: string | null; lang: string | null; address?: string | null };
  mutations: RouteMutations;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const maps = useMapLinks();
  const [driving, setDriving] = useState(false);
  const { updateStay, deleteStay, createStay } = mutations;
  // The choice shows at once, until the answer brings it or takes it back.
  const status =
    (updateStay.isPending && updateStay.variables.id === stay.id && updateStay.variables.bookingStatus) ||
    stay.bookingStatus;

  // What the source's licence asks for, once, below the last of what is from there.
  const sourced =
    (place?.website && "website") || (place?.phone && "phone") || (place && !stay.address && "address");
  const credit = (fact: "address" | "phone" | "website") =>
    place && sourced === fact && <p className={routeStyles.quiet}>{sourceCredit(place.ref)}</p>;

  const remove = () =>
    deleteStay.mutate(stay.id, {
      onSuccess: () => {
        onDeleted();
        toast.undoable(`${stay.name} deleted`, () => {
          const { createdAt: _c, updatedAt: _u, coordsFetchedAt: _f, ...values } = stay;
          createStay.mutate(values);
        });
      },
    });

  return (
    <>
      <DetailSection label="Status and dates">
        <Segmented
          label="Booking Status"
          value={status}
          onChange={(bookingStatus) => updateStay.mutate({ id: stay.id, bookingStatus })}
          options={bookingStatuses.map((s) => ({ ...s, icon: <MarkShape status={s.value} /> }))}
        />
        <dl className={styles.ends}>
          <End label="Check-in" date={stay.checkInDate} time={stay.checkInTime} word="from" />
          <End label="Check-out" date={stay.checkOutDate} time={stay.checkOutTime} word="until" />
        </dl>
      </DetailSection>
      <Facts
        facts={[
          stay.bookingRef && {
            label: "Booking reference",
            value: <Copyable what="booking reference" value={stay.bookingRef} strong />,
          },
          address && {
            label: "Address",
            value: (
              <>
                <Copyable what="address" value={address} />
                {credit("address")}
              </>
            ),
          },
          stay.price !== null &&
            stay.currency && {
              label: "Price",
              value: (
                <>
                  <PriceText price={stay.price} currency={stay.currency} />
                  {nights > 1 && (
                    <p className={routeStyles.quiet}>
                      {formatMoney(Math.round(stay.price / nights), stay.currency)} a night
                    </p>
                  )}
                </>
              ),
            },
          place?.phone && {
            label: "Phone",
            value: (
              <>
                <a href={`tel:${place.phone.replace(/[^+\d]/g, "")}`}>{place.phone}</a>
                {credit("phone")}
              </>
            ),
          },
          place?.website && {
            label: "Website",
            value: (
              <>
                <a href={place.website} target="_blank" rel="noreferrer">
                  {bareLink(place.website)}
                </a>
                {credit("website")}
              </>
            ),
          },
        ]}
      />
      <DocumentsSection tripId={tripId} ownerType="stay" ownerId={stay.id} name={stay.name} />
      <NotesEditor
        label="Notes about this Stay"
        value={stay.notes}
        hint="The way in, the door code, when breakfast is…"
        busy={updateStay.isPending}
        onSave={(notes) => updateStay.mutateAsync({ id: stay.id, notes })}
      />
      <DetailActions>
        <Button variant="text" icon="edit" onClick={onEdit}>
          Edit
        </Button>
        {(hasPlace(stay) || address) && (
          <LinkButton variant="text" icon="open_in_new" {...maps.place({ ...stay, address })}>
            {maps.name}
          </LinkButton>
        )}
        <Button variant="text" icon="fullscreen" onClick={() => setDriving(true)}>
          Show driver
        </Button>
        <Button variant="text" icon="delete" busy={deleteStay.isPending} onClick={remove}>
          Delete
        </Button>
      </DetailActions>
      <ShowDriver place={driving ? { name: stay.name, ...driver } : null} onClose={() => setDriving(false)} />
    </>
  );
}

/** "Sat 12 Apr, from 15:00" */
function End({
  label,
  date,
  time,
  word,
}: {
  label: string;
  date: string;
  time: string | null;
  word: string;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>{formatDate(date).replaceAll(" ", "\u00a0")}</strong>
        {time && `, ${word}\u00a0${time}`}
      </dd>
    </div>
  );
}

function Copyable({ what, value, strong }: { what: string; value: string; strong?: boolean }) {
  return (
    <div className={styles.copyable}>
      {strong ? <strong>{value}</strong> : <span>{value}</span>}
      <CopyButton what={what} value={value} />
    </div>
  );
}
