import { useServerVersion } from "../lib/config.ts";

/** "Travelog 2026.12.3 (dae9ec1)", or "Travelog dev" from a checkout; nothing while offline. */
export function ServerVersion({ className }: { className?: string }) {
  const server = useServerVersion().data;
  if (!server) return null;
  return (
    <p className={className}>
      Travelog {server.version}
      {server.revision && ` (${server.revision})`}
    </p>
  );
}
