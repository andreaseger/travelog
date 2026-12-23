import { resolveSetting } from "@travelog/domain/rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../components/Button.tsx";
import { LabelTab } from "../components/Chip.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { TextField } from "../components/Field.tsx";
import { Icon } from "../components/Icon.tsx";
import { send, type TripInput } from "../data/route.ts";
import { tripsQuery } from "../data/trip.ts";
import { type City, CityField } from "../features/CityField.tsx";
import type { DateRange } from "../features/dateRange.ts";
import { RangeCalendar } from "../features/RangeCalendar.tsx";
import { formText } from "../features/route/forms.tsx";
import { formatLongDate } from "../features/route/format.ts";
import styles from "../features/route/Route.module.css";
import { api } from "../lib/api.ts";
import { defaultsQuery } from "../data/settings.ts";
import { requireSession } from "../lib/auth.ts";
import { Separated } from "../components/Separated.tsx";

export const Route = createFileRoute("/")({
  beforeLoad: requireSession,
  component: Trips,
});

const roleText: Record<string, string> = { owner: "Owner", coeditor: "Co-editor" };

/** Your Trips, newest first, and a form for a new one. */
function Trips() {
  const trips = useQuery(tripsQuery);
  const [creating, setCreating] = useState(false);
  const list = trips.data ?? [];
  return (
    <main className={styles.tripsPage}>
      <div className={styles.tripsHead}>
        <div className={styles.section}>
          <span className={styles.brand}>
            <img src="/favicon.svg" width={30} height={30} alt="" /> Travelog
          </span>
          <h1>Trips</h1>
        </div>
        {!creating && list.length > 0 && (
          <Button variant="primary" icon="add" onClick={() => setCreating(true)}>
            New Trip
          </Button>
        )}
      </div>
      {creating && <NewTrip onCancel={() => setCreating(false)} />}
      {trips.isError && <p className={styles.error}>Couldn't load your Trips: {trips.error.message}</p>}
      {trips.isSuccess && list.length === 0 && !creating && (
        <EmptyState
          icon="luggage"
          title="Plan your first Trip"
          actions={
            <Button variant="primary" icon="add" onClick={() => setCreating(true)}>
              New Trip
            </Button>
          }
        >
          Plan the route first: where you go, how long you stay and how you get there.
        </EmptyState>
      )}
      {list.length > 0 && (
        <nav aria-label="Your Trips">
          {list.map((trip) => (
            <Link key={trip.id} to="/trips/$tripId" params={{ tripId: trip.id }} className={styles.tripCard}>
              <span className={styles.tripCardText}>
                <strong className={styles.h3}>{trip.name}</strong>
                <span className={`${styles.small} ${styles.muted}`}>
                  <Separated
                    parts={[
                      <span key="dates" className={styles.mono}>
                        {formatLongDate(trip.startDate)} – {formatLongDate(trip.endDate)}
                      </span>,
                      roleText[trip.role] ?? trip.role,
                    ]}
                  />
                </span>
              </span>
              <Icon name="chevron_right" size={24} />
            </Link>
          ))}
        </nav>
      )}
      <div>
        <Link to="/settings" className={styles.linkButton}>
          Settings
        </Link>
      </div>
    </main>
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
      className={`${styles.form} ${styles.card}`}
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
      <LabelTab as="h2">New Trip</LabelTab>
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
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" busy={create.isPending}>
          Create Trip
        </Button>
      </div>
    </form>
  );
}
