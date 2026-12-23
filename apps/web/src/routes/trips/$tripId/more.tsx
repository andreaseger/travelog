import { createFileRoute } from "@tanstack/react-router";
import { ActionRow, separated } from "../../../components/index.ts";
import { useOverview } from "../../../data/trip.ts";
import styles from "../../../features/More.module.css";
import { plural } from "../../../features/route/format.ts";
import { openTodoCount } from "../../../features/route/TodoPanel.tsx";
import { DataCredits, ServerVersion } from "../../../features/ServerVersion.tsx";
import { useSignOut } from "../../../features/SignOut.tsx";
import { ideasLink } from "../../../features/stop/links.ts";
import { TripFrame } from "../../../features/TripFrame.tsx";

export const Route = createFileRoute("/trips/$tripId/more")({
  component: Page,
});

/** The phone's More tab: what belongs to the Trip, then what belongs to you. */
function Page() {
  const { tripId } = Route.useParams();
  const overview = useOverview(tripId).data;
  const signOut = useSignOut();
  const params = { tripId };
  const conflicts = overview?.todos.filter((t) => t.kind === "conflict").length ?? 0;
  const open = overview ? openTodoCount(overview) - conflicts : 0;
  const settings = "/trips/$tripId/settings";
  const content = (
    <div className={styles.more}>
      <nav aria-label="This Trip">
        <h2 className={styles.heading}>{overview?.trip.name}</h2>
        <ActionRow
          icon="checklist"
          label="To-dos"
          text={separated([conflicts > 0 && plural(conflicts, "Conflict"), open > 0 && `${open} to do`])}
          chevron
          link={{ to: "/trips/$tripId/route", params, search: { tab: "todos" } }}
        />
        <ActionRow
          icon="lightbulb"
          label="Ideas"
          text="Every place, by area"
          chevron
          link={ideasLink(tripId)}
        />
        <ActionRow
          icon="sticky_note_2"
          label="Trip notes"
          chevron
          link={{ to: "/trips/$tripId/route", params, search: { tab: "notes" } }}
        />
        <ActionRow
          icon="group"
          label="Share this Trip"
          chevron
          link={{ to: settings, params, hash: "share" }}
        />
        <ActionRow icon="edit_note" label="Trip settings" chevron link={{ to: settings, params }} />
      </nav>
      <nav aria-label="Travelog">
        <h2 className={styles.heading}>Travelog</h2>
        <ActionRow icon="luggage" label="All Trips" chevron link={{ to: "/" }} />
        <ActionRow
          icon="settings"
          label="Settings"
          text="Theme, Stops, map app, account"
          chevron
          link={{ to: "/settings" }}
        />
        <ActionRow icon="logout" label="Sign out" disabled={signOut.busy} onClick={signOut.signOut} />
      </nav>
      {signOut.dialog}
      <footer className={styles.about}>
        <ServerVersion />
        <DataCredits />
      </footer>
    </div>
  );
  return <TripFrame tripId={tripId} list={content} phone={{ tab: "more", title: <h1>More</h1>, content }} />;
}
