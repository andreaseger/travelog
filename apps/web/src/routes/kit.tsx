import { createFileRoute } from "@tanstack/react-router";
import { KitPage } from "../kit/KitPage.tsx";

export const Route = createFileRoute("/kit")({
  component: KitPage,
});
