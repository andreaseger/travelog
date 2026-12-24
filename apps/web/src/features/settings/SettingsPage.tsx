import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "@tanstack/react-router";
import { useEffect } from "react";
import { useDocumentAccess } from "../../data/documents.ts";
import { defaultsQuery } from "../../data/settings.ts";
import { useOverview } from "../../data/trip.ts";
import { PageShell } from "../../layouts/PageShell.tsx";
import { useAppConfig } from "../../lib/config.ts";
import { AndroidApp } from "../AndroidApp.tsx";
import { MapAppField } from "../MapAppField.tsx";
import { MapLayersField } from "../MapLayersField.tsx";
import { DataCredits, ServerVersion } from "../ServerVersion.tsx";
import { SyncStatus } from "../SyncStatus.tsx";
import { AppMenu } from "../TripMenu.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { Appearance } from "./Appearance.tsx";
import { CopyField } from "./CopyField.tsx";
import { PaperlessSettings } from "./PaperlessSettings.tsx";
import { DefaultsSettings } from "./DefaultsSettings.tsx";
import { SettingsLayout, type SettingsSection } from "./SettingsLayout.tsx";
import styles from "./Settings.module.css";

function Agents({ url }: { url: string }) {
  return (
    <>
      <CopyField label="MCP URL" value={url} />
      <p className={styles.small}>
        They read your Trips, enter bookings from confirmation emails and turn Inbox items into Ideas. What
        they change shows in a Trip's history as made by the agent.
      </p>
      <ol className={`${styles.steps} ${styles.small}`}>
        <li>
          In Claude: Settings → Connectors → Add custom connector, with this URL. Leave the OAuth fields
          empty.
        </li>
        <li>Connect, sign in to Travelog if asked, and choose Read only or Read and change.</li>
        <li>Tick Also allow deleting only if you want that. To change it later, connect again.</li>
      </ol>
    </>
  );
}

/** What is yours on every Trip, and in between what every Trip on this server starts from. */
export function SettingsPage() {
  const { from: tripId } = useSearch({ from: "/settings" });
  const trip = useOverview(tripId ?? "", !!tripId).data?.trip;
  const mcpUrl = useAppConfig().data?.mcpUrl;
  const { mayChoose } = useDocumentAccess();
  const defaults = useQuery(defaultsQuery);

  // A link to a section, once what stands above it is there.
  const hash = useLocation({ select: (l) => l.hash });
  const ready = !defaults.isPending;
  useEffect(() => {
    if (hash && ready) document.getElementById(hash)?.scrollIntoView();
  }, [hash, ready]);

  const sections: SettingsSection[] = [
    { id: "appearance", title: "Appearance", content: <Appearance /> },
    {
      id: "device",
      title: "This device",
      text: "Saved here only. Your phone has its own.",
      content: (
        <>
          <MapAppField />
          <MapLayersField />
        </>
      ),
    },
    {
      id: "defaults",
      title: "Defaults for all Trips",
      text: "Every Trip uses these until it sets its own.",
      content: <DefaultsSettings />,
    },
    { id: "account", title: "Account", content: <AccountSettings /> },
    ...(mayChoose
      ? [
          {
            id: "documents",
            title: "Documents",
            text: "From your Paperless. Only you can search it; what you link in a Trip, everyone in that Trip can open.",
            content: <PaperlessSettings />,
          },
        ]
      : []),
    ...(mcpUrl
      ? [
          {
            id: "agents",
            title: "Agents",
            text: "Let Claude or another agent work on your Trips.",
            content: <Agents url={mcpUrl} />,
          },
        ]
      : []),
    {
      id: "about",
      title: "About",
      content: (
        <>
          <ServerVersion />
          <AndroidApp />
          <DataCredits className={styles.small} />
        </>
      ),
    },
  ];
  return (
    <PageShell
      back={
        tripId && trip
          ? { label: trip.name, link: { to: "/trips/$tripId", params: { tripId } } }
          : { label: "All Trips", link: { to: "/" } }
      }
      status={<SyncStatus tripId={tripId} />}
      menu={<AppMenu />}
    >
      <SettingsLayout
        title="Settings"
        text="Yours, on every Trip. Only the defaults are shared with everyone here."
        sections={sections}
      />
    </PageShell>
  );
}
