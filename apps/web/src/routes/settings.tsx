import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "../features/settings/SettingsPage.tsx";
import { requireSession } from "../lib/auth.ts";

export const Route = createFileRoute("/settings")({
  beforeLoad: requireSession,
  component: SettingsPage,
});
