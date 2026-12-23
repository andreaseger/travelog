import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Button, TextField } from "../components/index.ts";
import { useSignOut } from "../features/SignOut.tsx";
import { SinglePage } from "../layouts/PageShell.tsx";
import { api } from "../lib/api.ts";
import {
  authClient,
  deviceName,
  passkeysSupported,
  refreshSession,
  safeRedirect,
  useSession,
  type Session,
} from "../lib/auth.ts";
import { useAppConfig } from "../lib/config.ts";
import s from "./-login.module.css";

type LoginSearch = { redirect?: string; error?: string };

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: Login,
});

const ERRORS: Record<string, string> = {
  INVALID_TOKEN: "That sign-in link has expired or was already used. Send yourself a new one.",
  EXPIRED_TOKEN: "That sign-in link has expired. Send yourself a new one.",
  EMAIL_NOT_ALLOWED: "This email can't sign in here.",
  new_user_signup_disabled: "This email can't sign in here.",
};

/** Remembers on this device that the passkey offer was answered, so it is made only once. */
const OFFER_KEY = "travelog.passkey-offer";

function Login() {
  const session = useSession();
  return (
    <SinglePage labelledBy="login-title">
      {session.isPending ? (
        <>
          <h1 id="login-title">Travelog</h1>
          <p className="muted">Checking…</p>
        </>
      ) : session.data ? (
        <SignedIn session={session.data} />
      ) : (
        <SignInForm />
      )}
    </SinglePage>
  );
}

function SignInForm() {
  const { redirect, error: linkError } = Route.useSearch();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const devLogin = useAppConfig().data?.devLogin;
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"link" | "passkey" | "dev" | null>(null);
  const [error, setError] = useState<string | null>(linkError ? (ERRORS[linkError] ?? linkError) : null);

  // Conditional UI: saved passkeys show up in the email field's autofill.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!(await conditionalMediationAvailable()) || cancelled) return;
      const res = await authClient.signIn.passkey({ autoFill: true });
      if (cancelled || !res.data) return;
      rememberOffer();
      await refreshSession(queryClient);
    })();
    return () => {
      cancelled = true;
    };
  }, [queryClient]);

  async function signedIn() {
    rememberOffer();
    await refreshSession(queryClient);
  }

  async function sendLink(e: FormEvent) {
    e.preventDefault();
    setBusy("link");
    setError(null);
    const back = `${window.location.origin}/login`;
    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: redirect ? `${back}?redirect=${encodeURIComponent(safeRedirect(redirect))}` : back,
      errorCallbackURL: back,
    });
    setBusy(null);
    if (error) setError(ERRORS[error.code ?? ""] ?? error.message ?? "Couldn't send the link. Try again.");
    else setSentTo(email);
  }

  async function passkey() {
    setBusy("passkey");
    setError(null);
    const res = await authClient.signIn.passkey();
    setBusy(null);
    if (res.error) setError(res.error.message ?? "That didn't work. Try again or use a sign-in link.");
    else await signedIn();
  }

  /** Dev servers with DEV_LOGIN set: no link, no "You're signed in" stop, straight to the app. */
  async function signInAsDev() {
    setBusy("dev");
    setError(null);
    const ok = await api.api.dev.login.$post().then(
      (res) => res.ok,
      () => false,
    );
    if (!ok) {
      setBusy(null);
      setError("The dev sign-in didn't work. Check DEV_LOGIN and ALLOWED_EMAILS on the server.");
      return;
    }
    await refreshSession(queryClient);
    await navigate({ href: safeRedirect(redirect) });
  }

  if (sentTo) {
    return (
      <>
        <h1 id="login-title">Check your inbox</h1>
        <p>
          We sent a sign-in link to <strong>{sentTo}</strong>. It works once, for 15 minutes.
        </p>
        <Button size="large" fullWidth onClick={() => setSentTo(null)}>
          Use a different email
        </Button>
      </>
    );
  }

  return (
    <>
      <h1 id="login-title">Travelog</h1>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <Button
        variant="primary"
        size="large"
        fullWidth
        icon="passkey"
        busy={busy === "passkey"}
        disabled={busy !== null}
        onClick={passkey}
      >
        Sign in with a passkey
      </Button>
      <form className={s.byEmail} onSubmit={sendLink}>
        <TextField
          label="Or get a link by email"
          type="email"
          name="email"
          required
          placeholder="name@example.com"
          // "webauthn" lets the browser offer saved passkeys here.
          autoComplete="email webauthn"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" size="large" fullWidth busy={busy === "link"} disabled={busy !== null}>
          Send me a link
        </Button>
      </form>
      {devLogin && (
        <Button size="large" fullWidth busy={busy === "dev"} disabled={busy !== null} onClick={signInAsDev}>
          Sign in as {devLogin} (dev)
        </Button>
      )}
    </>
  );
}

function SignedIn({ session }: { session: Session }) {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const [offer, setOffer] = useState(() => passkeysSupported() && !offerAnswered());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const target = safeRedirect(redirect);
  const label = session.user.name || session.user.email;

  async function addPasskey() {
    setBusy(true);
    setError(null);
    const res = await authClient.passkey.addPasskey({ name: deviceName() });
    setBusy(false);
    if (res?.error) {
      setError(res.error.message ?? "The passkey wasn't saved. You can try again or skip it.");
      return;
    }
    rememberOffer();
    setAdded(true);
    setOffer(false);
  }

  function skip() {
    rememberOffer();
    setOffer(false);
  }

  return (
    <>
      <h1 id="login-title">You're signed in</h1>
      <p>
        Signed in as <strong>{label}</strong>.
      </p>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      {offer ? (
        <>
          <p className="muted">
            Add a passkey to this device to sign in next time with your fingerprint, face or screen lock,
            without waiting for an email.
          </p>
          <Button variant="primary" size="large" fullWidth icon="passkey" busy={busy} onClick={addPasskey}>
            Add a passkey
          </Button>
          <Button size="large" fullWidth disabled={busy} onClick={skip}>
            Not now
          </Button>
        </>
      ) : (
        <>
          {added && <p className="muted">Passkey added. Next time, sign in with it.</p>}
          <Button variant="primary" size="large" fullWidth onClick={() => void navigate({ href: target })}>
            Continue
          </Button>
        </>
      )}
      <div className={s.quiet}>
        <Button variant="text" onClick={signOut.signOut} disabled={signOut.busy}>
          Sign out
        </Button>
      </div>
      {signOut.dialog}
    </>
  );
}

async function conditionalMediationAvailable() {
  if (!passkeysSupported()) return false;
  try {
    return (await PublicKeyCredential.isConditionalMediationAvailable?.()) === true;
  } catch {
    return false;
  }
}

function offerAnswered() {
  try {
    return localStorage.getItem(OFFER_KEY) === "done";
  } catch {
    return false;
  }
}

function rememberOffer() {
  try {
    localStorage.setItem(OFFER_KEY, "done");
  } catch {
    // Private mode: the offer just comes back next time.
  }
}
