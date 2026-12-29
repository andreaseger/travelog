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
import { DataCredits, ServerVersion, SourceCode } from "../ServerVersion.tsx";
import { SyncStatus } from "../SyncStatus.tsx";
import { AppMenu } from "../TripMenu.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { MapDataSettings } from "./MapDataSettings.tsx";
import { AgentSettings } from "./AgentSettings.tsx";
import { Appearance } from "./Appearance.tsx";
import { PaperlessSettings } from "./PaperlessSettings.tsx";
import { DefaultsSettings } from "./DefaultsSettings.tsx";
import { SettingsLayout, type SettingsSection } from "./SettingsLayout.tsx";
import styles from "./Settings.module.css";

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
    {
      id: "map-data",
      title: "Map data",
      text: "One copy for everyone on this server, and for the Android app.",
      content: <MapDataSettings />,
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
            content: <AgentSettings url={mcpUrl} />,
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
          <SourceCode className={styles.small} />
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
        text="Yours, on every Trip. Only the defaults and the map data are shared with everyone here."
        sections={sections}
      />
    </PageShell>
  );
}
