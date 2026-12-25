import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../../components/index.ts";
import { SinglePage } from "../../layouts/PageShell.tsx";
import { useSession } from "../../lib/auth.ts";
import s from "./-consent.module.css";

// Where the server's OAuth provider sends an MCP client's user (Claude, for example), both to sign in
// and to consent. The page grants reading always, writing unless the user picks read-only, and
// deleting only when ticked. The provider's signed query must reach /oauth2/consent byte for byte,
// so it is kept as raw text in localStorage across the sign-in detour (a magic link may open in
// another tab), never re-serialised by the router.

export const Route = createFileRoute("/oauth/consent")({ component: Consent });

const STORE_KEY = "travelog.oauth-query";
const SCOPE = { read: "trips:read", write: "trips:write", delete: "trips:delete" };

/** The signed query of this authorization request: from the URL, or saved before signing in. */
function oauthQuery(): string | null {
  const fromUrl = window.location.search.slice(1);
  if (new URLSearchParams(fromUrl).has("sig")) {
    try {
      localStorage.setItem(STORE_KEY, fromUrl);
    } catch {
      // Private mode: the URL still has it.
    }
    return fromUrl;
  }
  try {
    const saved = localStorage.getItem(STORE_KEY);
    const exp = Number(new URLSearchParams(saved ?? "").get("exp"));
    return saved && exp * 1000 > Date.now() ? saved : null;
  } catch {
    return null;
  }
}

function forget() {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    // Nothing saved.
  }
}

function Consent() {
  const session = useSession();
  const [query] = useState(oauthQuery);

  useEffect(() => {
    if (session.isSuccess && !session.data && query) {
      window.location.assign(`/login?redirect=${encodeURIComponent("/oauth/consent")}`);
    }
  }, [session.isSuccess, session.data, query]);

  return (
    <SinglePage labelledBy="consent-title">
      {!query ? (
        <>
          <h1 id="consent-title">Request expired</h1>
          <p>This connection request is no longer valid. Start connecting again from your AI app.</p>
        </>
      ) : session.data ? (
        <ConsentForm query={query} />
      ) : (
        <>
          <h1 id="consent-title">Travelog</h1>
          <p className="muted">Checking…</p>
        </>
      )}
    </SinglePage>
  );
}

/**
 * Where the app sends the browser back: the redirect URI's host (or its scheme for a native app).
 * The provider has checked it against the app's registration, and anyone can register an app
 * named "Claude", so this is what tells the user who is really asking.
 */
function redirectHost(uri: string | null) {
  try {
    const url = new URL(uri ?? "");
    return url.host || url.protocol.replace(/:$/, "");
  } catch {
    return "an unknown address";
  }
}

function ConsentForm({ query }: { query: string }) {
  const params = new URLSearchParams(query);
  const requested = new Set((params.get("scope") ?? Object.values(SCOPE).join(" ")).split(" "));
  const clientId = params.get("client_id") ?? "";
  const client = useQuery({
    queryKey: ["oauth-client", clientId],
    queryFn: async () => {
      const res = await fetch(`/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`);
      if (!res.ok) throw new Error("Unknown app");
      return (await res.json()) as { client_name?: string; client_uri?: string };
    },
  });
  const canAskWrite = requested.has(SCOPE.write);
  const canAskDelete = requested.has(SCOPE.delete);
  const [write, setWrite] = useState(canAskWrite);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = client.data?.client_name || "An app";
  const host = redirectHost(params.get("redirect_uri"));

  async function answer(accept: boolean, e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    const granted = [...requested].filter(
      (scope) =>
        (scope !== SCOPE.write || write) &&
        (scope !== SCOPE.delete || (write && remove)) &&
        Object.values(SCOPE).concat("offline_access").includes(scope),
    );
    const res = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Denying sends no scope: the provider checks a sent scope against the request.
      body: JSON.stringify(
        accept ? { accept, scope: granted.join(" "), oauth_query: query } : { accept, oauth_query: query },
      ),
    });
    const body = (await res.json().catch(() => null)) as { url?: string; error_description?: string } | null;
    if (!res.ok || !body?.url) {
      setBusy(false);
      setError(body?.error_description ?? "That didn't work. Start connecting again from your AI app.");
      return;
    }
    forget();
    window.location.assign(body.url);
  }

  return (
    <form className={s.form} onSubmit={(e) => void answer(true, e)}>
      <h1 id="consent-title">Connect {name}</h1>
      <p>
        <strong>{name}</strong> at <strong>{host}</strong> wants to use your Trips as an agent. Everything it
        changes is recorded in each Trip's history under its name.
      </p>
      <p className="muted">
        You'll be sent back to {host}. Only allow this if that is where you started connecting.
      </p>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <fieldset className={s.choices}>
        <legend>What may it do?</legend>
        <label className={s.choice}>
          <input type="radio" name="access" checked={!write} onChange={() => setWrite(false)} />
          <span>
            Read only
            <small>See Trips, Stops, Ideas, Day Plans, To-dos and the Inbox.</small>
          </span>
        </label>
        <label className={s.choice}>
          <input
            type="radio"
            name="access"
            checked={write}
            disabled={!canAskWrite}
            onChange={() => setWrite(true)}
          />
          <span>
            Read and change
            <small>
              Also create Trips, Destinations and Stops, and add and edit Legs, bookings, Stays, Ideas, Day
              Plans, To-dos and Inbox items.
            </small>
          </span>
        </label>
        <label className={s.choice}>
          <input
            type="checkbox"
            checked={write && remove}
            disabled={!write || !canAskDelete}
            onChange={(e) => setRemove(e.target.checked)}
          />
          <span>
            Also allow deleting
            <small>
              Off unless you need it. With it, the app can delete anything it can see, whole Trips included;
              without it, nothing.
            </small>
          </span>
        </label>
      </fieldset>
      <div className={s.actions}>
        <Button size="large" disabled={busy} onClick={() => void answer(false)}>
          Deny
        </Button>
        <Button type="submit" variant="primary" size="large" busy={busy}>
          Allow
        </Button>
      </div>
    </form>
  );
}
