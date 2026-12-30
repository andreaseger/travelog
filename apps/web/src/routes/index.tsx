import { daysBetween, resolveSetting } from "@travelog/domain/rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { Button, IconButton } from "../components/Button.tsx";
import { SectionTitle } from "../components/Labels.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { TextField } from "../components/Field.tsx";
import { Icon } from "../components/Icon.tsx";
import { send, type TripInput } from "../data/route.ts";
import { tripsQuery } from "../data/trip.ts";
import { type City, CityField } from "../features/CityField.tsx";
import type { DateRange } from "../features/dateRange.ts";
import { RangeCalendar } from "../features/RangeCalendar.tsx";
import { Thumb } from "../features/pictures/Picture.tsx";
import { TripPictureButton } from "../features/pictures/TripPicture.tsx";
import { formText } from "../features/route/forms.tsx";
import { formatDateRange, formatLongDate } from "../features/route/format.ts";
import { SyncStatus } from "../features/SyncStatus.tsx";
import { todayIso } from "../features/TripFrame.tsx";
import { AppMenu } from "../features/TripMenu.tsx";
import { NightBlock } from "../layouts/NightBar.tsx";
import { stopNights } from "../layouts/nights.ts";
import { PageShell } from "../layouts/PageShell.tsx";
import styles from "./-trips.module.css";
import { api } from "../lib/api.ts";
import { defaultsQuery } from "../data/settings.ts";
import { requireSession } from "../lib/auth.ts";
import { separated } from "../components/Separated.tsx";

export const Route = createFileRoute("/")({
  beforeLoad: requireSession,
  component: Trips,
});

const roleText: Record<string, string> = { owner: "Owner", coeditor: "Co-editor" };

/** Your Trips, the one under way or next first, those behind you last, and a form for a new one. */
function Trips() {
  const trips = useQuery(tripsQuery);
  const [creating, setCreating] = useState(false);
  const list = trips.data ?? [];
  const today = todayIso(undefined);
  const ahead = list.filter((t) => t.endDate >= today).toReversed();
  const past = list.filter((t) => t.endDate < today);
  return (
    <PageShell status={<SyncStatus />} menu={<AppMenu />}>
      <div className={styles.page}>
        <div className={styles.head}>
          <h1>Trips</h1>
          <div className={styles.headEnd}>
            <Link to="/ideas" className={styles.ideas}>
              <Icon name="lightbulb" size={20} />
              All Ideas
            </Link>
            {!creating && list.length > 0 && (
              <IconButton icon="add" size={22} label="New Trip" onClick={() => setCreating(true)} />
            )}
          </div>
        </div>
        {creating && <NewTrip onCancel={() => setCreating(false)} />}
        {trips.isError && <p className={styles.error}>Couldn't load your Trips: {trips.error.message}</p>}
        {trips.isSuccess && list.length === 0 && !creating && (
          <EmptyState
            title="Plan your first Trip"
            actions={
              <Button variant="primary" onClick={() => setCreating(true)}>
                New Trip
              </Button>
            }
          >
            Plan the route first: where you go, how long you stay and how you get there.
          </EmptyState>
        )}
        {list.length > 0 && (
          <nav aria-label="Your Trips">
            {ahead.map((trip) => (
              <TripRow key={trip.id} trip={trip} today={today} />
            ))}
            {past.length > 0 && <h2 className={styles.past}>Past</h2>}
            {past.map((trip) => (
              <TripRow key={trip.id} trip={trip} today={today} />
            ))}
          </nav>
        )}
      </div>
    </PageShell>
  );
}

type ListedTrip = InferResponseType<typeof api.api.trips.$get, 200>[number];

/** A Trip with its nights as in the night bar: how long, how far booked, and where you are. */
function TripRow({ trip, today }: { trip: ListedTrip; today: string }) {
  const under = trip.startDate <= today && today <= trip.endDate;
  const sameYear = trip.startDate.slice(0, 4) === trip.endDate.slice(0, 4);
  return (
    <div className={styles.row}>
      <Link to="/trips/$tripId" params={{ tripId: trip.id }} className={styles.trip}>
        {trip.picture && (
          <span className={styles.picture}>
            <Thumb picture={trip.picture} size="large" />
          </span>
        )}
        <strong className={styles.name}>{trip.name}</strong>
        <span className={styles.dates}>
          {separated([
            sameYear
              ? `${formatDateRange(trip.startDate, trip.endDate)} ${trip.endDate.slice(0, 4)}`
              : `${formatLongDate(trip.startDate)} – ${formatLongDate(trip.endDate)}`,
            under && `day ${daysBetween(trip.startDate, today) + 1} today`,
          ])}
        </span>
        <span className={styles.nights} aria-hidden="true">
          {trip.stops.map((stop) => (
            <span key={stop.id}>
              {stopNights(stop, today).map((night) => (
                <NightBlock key={night.date} {...night} />
              ))}
            </span>
          ))}
        </span>
        <span className={styles.role}>{roleText[trip.role] ?? trip.role}</span>
        <Icon name="chevron_right" size={20} className={styles.chevron} />
      </Link>
      <TripPictureButton trip={trip} />
    </div>
  );
}

function NewTrip({ onCancel }: { onCancel: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [dates, setDates] = useState<DateRange>({ start: null, end: null });
  // Picking Home from the city list fills in its time zone; it stays editable.
  const [home, setHome] = useState<City | null>(null);
  // Both left alone, the Trip takes the Home of all Trips.
  const [homeTimeZone, setHomeTimeZone] = useState<string | null>(null);
  const defaults = useQuery(defaultsQuery).data;
  const usual = resolveSetting("home", { allTrips: defaults?.own ?? {} }).value;
  const pickHome = (city: City | null) => {
    if (city) setHomeTimeZone(city.timeZone);
    else if (home && homeTimeZone === home.timeZone) setHomeTimeZone(null);
    setHome(city);
  };
  const create = useMutation({
    mutationFn: (json: TripInput) => send(api.api.trips.$post({ json })),
    onSuccess: async (trip) => {
      await queryClient.invalidateQueries({ queryKey: tripsQuery.queryKey });
      void navigate({ to: "/trips/$tripId/route", params: { tripId: trip.id }, search: { add: 0 } });
    },
    onError: (e) => setError(e.message),
  });
  return (
    <form
      className={styles.form}
      aria-label="New Trip"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        const data = new FormData(event.currentTarget);
        const startDate = formText(data, "startDate");
        const endDate = formText(data, "endDate");
        if (!startDate) return setError("Pick the day you leave home on the calendar.");
        if (!endDate) return setError("Pick the day you're back home on the calendar.");
        if (endDate < startDate) return setError("The Trip can't end before it starts.");
        create.mutate({
          name: formText(data, "name"),
          startDate,
          endDate,
          homeName: formText(data, "homeName") || undefined,
          homeTimeZone: homeTimeZone?.trim() || undefined,
        });
      }}
    >
      <SectionTitle as="h2" small={false}>
        New Trip
      </SectionTitle>
      <TextField label="Name" name="name" required autoComplete="off" />
      <RangeCalendar
        label="Leave home and Back home"
        unit="days"
        value={dates}
        onChange={setDates}
        names={{ start: "startDate", end: "endDate" }}
        ends={{ start: "Leave home", end: "Back home" }}
        prompts={{ start: "Pick the day you leave home", end: "pick the day you're back home" }}
      />
      <div className={styles.fieldRow}>
        <CityField
          label="Home"
          name="homeName"
          placeholder={usual.name}
          hint={`Left empty: ${usual.name}, as for all Trips`}
          onPick={pickHome}
        />
        <TextField
          label="Home time zone"
          name="homeTimeZone"
          autoComplete="off"
          value={homeTimeZone ?? usual.timeZone}
          onChange={(e) => setHomeTimeZone(e.target.value)}
        />
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button variant="text" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" busy={create.isPending}>
          Create Trip
        </Button>
      </div>
    </form>
  );
}
