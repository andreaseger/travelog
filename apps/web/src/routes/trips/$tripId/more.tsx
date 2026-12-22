import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../../../components/Button.tsx";
import { LabelTab } from "../../../components/Chip.tsx";
import { Select } from "../../../components/Field.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { useRouteMutations } from "../../../data/route.ts";
import { useOverview } from "../../../data/trip.ts";
import { NotesEditor } from "../../../features/route/forms.tsx";
import styles from "../../../features/route/Route.module.css";
import { DataCredits, ServerVersion } from "../../../features/ServerVersion.tsx";
import { chooseMapApp, mapAppChoices, mapAppNames, useMapLinks, type MapApp } from "../../../lib/mapApp.ts";
import { TripFrame } from "../../../features/TripFrame.tsx";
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
  const maps = useMapLinks();
  const views = [
    { to: "/trips/$tripId/route", label: "Route", icon: "route" },
    { to: "/trips/$tripId/board", label: "Board", icon: "dashboard" },
    { to: "/trips/$tripId/days", label: "Days", icon: "calendar_month" },
  ] as const;
  const content = (
    <div className={styles.pane}>
      <section className={styles.section} aria-label="Planning">
        <LabelTab as="h2">Planning</LabelTab>
        <nav className={styles.moreLinks} aria-label="Planning views">
          {views.map((v) => (
            <Link key={v.to} to={v.to} params={{ tripId }} className={styles.tripCard}>
              <Icon name={v.icon} size={24} />
              <span className={styles.tripCardText}>
                <strong>{v.label}</strong>
              </span>
              <Icon name="chevron_right" size={24} />
            </Link>
          ))}
        </nav>
      </section>
      {overview?.role === "owner" && (
        <section className={styles.section} aria-label="Sharing">
          <LabelTab as="h2">Sharing</LabelTab>
          <nav className={styles.moreLinks} aria-label="Sharing">
            <Link to="/trips/$tripId/settings" params={{ tripId }} className={styles.tripCard}>
              <Icon name="share" size={24} />
              <span className={styles.tripCardText}>
                <strong>Sharing and settings</strong>
                <span className={`${styles.small} ${styles.muted}`}>
                  Co-editors, Share link, calendar, export, agents
                </span>
              </span>
              <Icon name="chevron_right" size={24} />
            </Link>
          </nav>
        </section>
      )}
      <section className={styles.section} aria-label="Trip notes">
        <LabelTab as="h2">Trip notes</LabelTab>
        {overview && (
          <NotesEditor
            label="Trip notes"
            value={overview.trip.notes}
            busy={mutations.patchTrip.isPending}
            onSave={(notes) => mutations.patchTrip.mutateAsync({ notes })}
          />
        )}
      </section>
      <section className={styles.section} aria-label="This device">
        <LabelTab as="h2">This device</LabelTab>
        <Select
          label="Open places in"
          value={maps.app}
          onChange={(event) => chooseMapApp(event.target.value as MapApp)}
        >
          {mapAppChoices().map((app) => (
            <option key={app} value={app}>
              {app === "system" ? "Ask the phone (any map app)" : mapAppNames[app]}
            </option>
          ))}
        </Select>
      </section>
      <section className={styles.section} aria-label="Account">
        <LabelTab as="h2">Account</LabelTab>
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
  return (
    <TripFrame tripId={tripId} view="route" list={content} phone={{ tab: "more", title: "More", content }} />
  );
}
