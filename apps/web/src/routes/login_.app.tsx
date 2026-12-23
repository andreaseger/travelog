import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../components/index.ts";
import { SinglePage } from "../layouts/PageShell.tsx";
import { requireSession, useSession } from "../lib/auth.ts";
import s from "./-login.module.css";

type AppLoginSearch = { challenge?: string; build?: "debug" };

/**
 * Where the Android app sends the browser to sign in: whoever is signed in here confirms, and the
 * link back carries a code that only the app that asked can use (apps/server/src/auth/app-login.ts).
 */
export const Route = createFileRoute("/login_/app")({
  validateSearch: (search: Record<string, unknown>): AppLoginSearch => ({
    challenge: typeof search.challenge === "string" ? search.challenge : undefined,
    // The debug build is installed next to the released app and has a link of its own.
    build: search.build === "debug" ? "debug" : undefined,
  }),
  beforeLoad: requireSession,
  component: AppLogin,
});

function AppLogin() {
  const { challenge, build } = Route.useSearch();
  const user = useSession().data?.user;
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/app/code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challenge }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { code } = (await res.json()) as { code: string };
      const back = `${build ? "travelog-debug" : "travelog"}://signed-in?code=${encodeURIComponent(code)}`;
      setLink(back);
      window.location.assign(back);
    } catch {
      setError("That didn't work. Go back to the app and tap Sign in again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SinglePage labelledBy="app-login-title">
      <h1 id="app-login-title">Sign in to the app</h1>
      {!challenge ? (
        <p>Open the Travelog app and tap Sign in there.</p>
      ) : (
        <>
          <p>
            The Travelog app on this phone gets access as <strong>{user?.name || user?.email}</strong>. Go on
            only if you just tapped Sign in there.
          </p>
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
          {link ? (
            // Some browsers follow a link to an app only when it is tapped.
            <p>
              <a href={link}>Open the Travelog app</a>
            </p>
          ) : (
            <Button variant="primary" size="large" fullWidth busy={busy} onClick={confirm}>
              Sign in to the app
            </Button>
          )}
        </>
      )}
    </SinglePage>
  );
}
