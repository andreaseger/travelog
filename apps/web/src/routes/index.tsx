import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "../lib/api.ts";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: async () => (await api.api.health.$get()).json(),
  });
  return (
    <main className="shell">
      <span className="label-tab">Travelog</span>
      <h1>Trips</h1>
      <p className="muted">{health.data?.ok ? "Server connected" : "Connecting…"}</p>
    </main>
  );
}
