import { useState, type FormEvent } from "react";
import { Button } from "../../components/Button.tsx";
import { useToast } from "../../components/Toast.tsx";
import type { RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import type { DateRange } from "../dateRange.ts";
import { changesDates, planTripDates } from "../tripDates.ts";
import { TripDatesFields } from "../TripDatesFields.tsx";
import { plural } from "./format.ts";
import styles from "./Route.module.css";

/** The Trip's dates, opened from the Route header. Moving everything can be undone from the toast. */
export function TripDatesForm({
  overview,
  mutations,
  onDone,
}: {
  overview: Overview;
  mutations: RouteMutations;
  onDone: () => void;
}) {
  const { trip } = overview;
  const toast = useToast();
  const [dates, setDates] = useState<DateRange>({ start: trip.startDate, end: trip.endDate });
  const [moveEverything, setMoveEverything] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const plan = planTripDates(trip, dates, moveEverything);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!plan.ok) return setError(plan.error);
    const before = { startDate: trip.startDate, endDate: trip.endDate };
    mutations.patchTrip.mutate(plan.patch, {
      onSuccess: () => {
        onDone();
        if (plan.days === 0) return toast.show({ message: "Trip dates saved", icon: "check" });
        const way = plan.days > 0 ? "later" : "earlier";
        toast.undoable(`Everything moved ${plural(Math.abs(plan.days), "day")} ${way}`, () =>
          mutations.patchTrip.mutate({ ...before, moveEverything: true }),
        );
      },
      // The server refuses dates that would leave Stops out, and says which.
      onError: (e) => setError(e.message),
    });
  };

  return (
    <form className={styles.form} aria-label="Trip dates" onSubmit={submit} noValidate>
      <TripDatesFields
        overview={overview}
        value={dates}
        onChange={setDates}
        moveEverything={moveEverything}
        onMoveEverythingChange={setMoveEverything}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button variant="quiet" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          busy={mutations.patchTrip.isPending}
          disabledReason={changesDates(trip, plan) ? undefined : "Nothing changed yet"}
        >
          Save dates
        </Button>
      </div>
    </form>
  );
}
