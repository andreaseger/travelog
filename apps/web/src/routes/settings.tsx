import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "../features/settings/SettingsPage.tsx";
import { requireSession } from "../lib/auth.ts";

export const Route = createFileRoute("/settings")({
  // The Trip it was opened from: the way back.
  validateSearch: (search: Record<string, unknown>): { from?: string } => ({
    ...(typeof search.from === "string" && { from: search.from }),
  }),
  beforeLoad: requireSession,
  component: SettingsPage,
});
