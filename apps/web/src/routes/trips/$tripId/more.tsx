import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../../../components/Button.tsx";
import { SectionTitle } from "../../../components/Labels.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { useRouteMutations } from "../../../data/route.ts";
import { useOverview } from "../../../data/trip.ts";
import { NotesEditor } from "../../../features/route/forms.tsx";
import styles from "../../../features/route/Route.module.css";
import { DataCredits, ServerVersion } from "../../../features/ServerVersion.tsx";
import { ideasLink, stopLink } from "../../../features/stop/links.ts";
import { destinationOf, todayIso, TripFrame } from "../../../features/TripFrame.tsx";
import { useSignOut } from "../../../features/SignOut.tsx";

export const Route = createFileRoute("/trips/$tripId/more")({
  component: Page,
});

/** The phone's More tab: Trip notes, the planning views, other Trips and signing out. */
function Page() {
  const { tripId } = Route.useParams();
  const overview = useOverview(tripId).data;
  const mutations = useRouteMutations(tripId);
  const signOut = useSignOut();
  // The Stop under way, else the next one.
  const today = todayIso(overview);
  const stop = overview && (overview.stops.find((s) => today <= s.departDate) ?? overview.stops.at(-1));
  const content = (
    <div className={styles.pane}>
      <section className={styles.section} aria-label="Planning">
        <SectionTitle as="h2">Planning</SectionTitle>
        <nav className={styles.moreLinks} aria-label="Planning views">
          <Link to="/trips/$tripId/route" params={{ tripId }} className={styles.tripCard}>
            <Icon name="route" size={24} />
            <span className={styles.tripCardText}>
              <strong>Route</strong>
            </span>
            <Icon name="chevron_right" size={24} />
          </Link>
          <Link {...ideasLink(tripId)} className={styles.tripCard}>
            <Icon name="lightbulb" size={24} />
            <span className={styles.tripCardText}>
              <strong>Ideas</strong>
              <span className={`${styles.small} ${styles.muted}`}>Every place, by area</span>
            </span>
            <Icon name="chevron_right" size={24} />
          </Link>
          {stop && (
            <Link {...stopLink(tripId, overview, stop.id)} className={styles.tripCard}>
              <Icon name="location_city" size={24} />
              <span className={styles.tripCardText}>
                <strong>{destinationOf(overview, stop.destinationId)?.name}</strong>
                <span className={`${styles.small} ${styles.muted}`}>Its Ideas, days, Stays and notes</span>
              </span>
              <Icon name="chevron_right" size={24} />
            </Link>
          )}
        </nav>
      </section>
      <section className={styles.section} aria-label="Settings">
        <SectionTitle as="h2">Settings</SectionTitle>
        <nav className={styles.moreLinks} aria-label="Settings">
          <Link to="/trips/$tripId/settings" params={{ tripId }} className={styles.tripCard}>
            <Icon name="tune" size={24} />
            <span className={styles.tripCardText}>
              <strong>Trip settings</strong>
              <span className={`${styles.small} ${styles.muted}`}>
                Dates, currencies, local names, Co-editors, Share link, calendar
              </span>
            </span>
            <Icon name="chevron_right" size={24} />
          </Link>
          <Link to="/settings" className={styles.tripCard}>
            <Icon name="settings" size={24} />
            <span className={styles.tripCardText}>
              <strong>Settings</strong>
              <span className={`${styles.small} ${styles.muted}`}>
                Map app, passkeys, defaults for all Trips
              </span>
            </span>
            <Icon name="chevron_right" size={24} />
          </Link>
        </nav>
      </section>
      <section className={styles.section} aria-label="Trip notes">
        <SectionTitle as="h2">Trip notes</SectionTitle>
        {overview && (
          <NotesEditor
            label="Trip notes"
            value={overview.trip.notes}
            busy={mutations.patchTrip.isPending}
            onSave={(notes) => mutations.patchTrip.mutateAsync({ notes })}
          />
        )}
      </section>
      <section className={styles.section} aria-label="Account">
        <SectionTitle as="h2">Account</SectionTitle>
        <div className={styles.actions}>
          <Link to="/" className={styles.linkButton}>
            All Trips
          </Link>
        </div>
        <Button icon="logout" onClick={signOut.signOut} disabled={signOut.busy}>
          Sign out
        </Button>
        {signOut.dialog}
        <ServerVersion className={`${styles.small} ${styles.muted}`} />
        <DataCredits className={`${styles.small} ${styles.muted}`} />
      </section>
    </div>
  );
  return <TripFrame tripId={tripId} list={content} phone={{ tab: "more", title: "More", content }} />;
}
