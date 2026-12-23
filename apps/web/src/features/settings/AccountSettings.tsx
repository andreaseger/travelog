import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Dialog, IconButton, ListRow, separated, TextField } from "../../components/index.ts";
import {
  devicesQuery,
  passkeysQuery,
  SignInAgain,
  useAccountMutations,
  type Passkey,
} from "../../data/account.ts";
import { deviceName, passkeysSupported, useSession, type Session } from "../../lib/auth.ts";
import { useSignOut } from "../SignOut.tsx";
import { useDraft } from "../useDraft.ts";
import { Part } from "./SettingsLayout.tsx";
import { dayOf } from "./settingText.ts";
import styles from "./Settings.module.css";

/** Name, passkeys and where you are signed in: nobody else sees or changes these. */
export function AccountSettings() {
  const session = useSession();
  if (!session.data)
    return session.isError ? (
      <p className={styles.error}>Your account loads when you're back online.</p>
    ) : null;
  const { data } = session;
  return (
    <>
      <NameFields user={data.user} />
      <PasskeysSection email={data.user.email} />
      <DevicesSection sessionId={data.session.id} />
    </>
  );
}

function NameFields({ user }: { user: Session["user"] }) {
  const { rename } = useAccountMutations();
  const [name, setName] = useDraft(user.name);
  const save = () => {
    const wanted = name.trim();
    if (!wanted) setName(user.name);
    else if (wanted !== user.name) rename.mutate(wanted);
  };
  return (
    <div className={styles.fieldRow}>
      <TextField
        label="Name"
        autoComplete="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => event.key === "Enter" && save()}
      />
      <dl className={styles.fact}>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dd className={styles.small}>Sign-in links go here</dd>
      </dl>
    </div>
  );
}

/** What a passkey is kept in, as far as the browser told when it was added. */
function passkeyKind({ synced, transports }: Passkey): string {
  if (synced) return "Synced to your other devices";
  return transports.length > 0 && !transports.includes("internal") ? "Security key" : "On one device only";
}

function PasskeysSection({ email }: { email: string }) {
  const passkeys = useQuery(passkeysQuery);
  const { addPasskey, renamePasskey, removePasskey } = useAccountMutations();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const list = passkeys.data ?? [];
  const nameOf = (p: Passkey) => p.name || "Passkey";
  const last = list.length === 1;
  const saveName = (event: FormEvent) => {
    event.preventDefault();
    const name = renaming?.name.trim();
    if (renaming && name) renamePasskey.mutate({ id: renaming.id, name });
    setRenaming(null);
  };
  return (
    <Part title="Passkeys">
      <p className={styles.small}>
        Sign in with your fingerprint, face or screen lock. A sign-in link by email always works too.
      </p>
      {passkeys.isError && <p className={styles.error}>Couldn't load your passkeys.</p>}
      {passkeys.isSuccess && list.length === 0 && <p className={styles.muted}>You have no passkey yet.</p>}
      {list.length > 0 && (
        <ul className={styles.list} aria-label="Your passkeys">
          {list.map((p) => {
            return (
              <li key={p.id}>
                <ListRow
                  title={nameOf(p)}
                  meta={separated([
                    passkeyKind(p),
                    p.createdAt && `added ${dayOf(p.createdAt)}`,
                    p.lastUsedAt ? `last used ${dayOf(p.lastUsedAt)}` : "not used yet",
                  ])}
                  trailing={
                    <>
                      <IconButton
                        icon="edit"
                        label={`Rename ${nameOf(p)}`}
                        onClick={() => setRenaming({ id: p.id, name: nameOf(p) })}
                      />
                      <IconButton
                        icon="delete"
                        label={`Remove ${nameOf(p)}`}
                        onClick={() => setRemoving(p)}
                      />
                    </>
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {!passkeysSupported() ? (
        <p className={styles.muted}>
          Passkeys can only be added over https (or on localhost), and this page is open over plain http.
        </p>
      ) : addPasskey.error instanceof SignInAgain ? (
        <SignInAgainPrompt
          email={email}
          withPasskey={list.length > 0}
          onConfirmed={() => addPasskey.mutate(undefined)}
        />
      ) : (
        <div className={styles.actions}>
          <Button icon="passkey" busy={addPasskey.isPending} onClick={() => addPasskey.mutate(undefined)}>
            Add a passkey
          </Button>
        </div>
      )}
      <Dialog
        open={!!renaming}
        onClose={() => setRenaming(null)}
        title="Rename this passkey"
        actions={
          <>
            <Button onClick={() => setRenaming(null)}>Cancel</Button>
            <Button type="submit" form="rename-passkey" variant="primary">
              Rename
            </Button>
          </>
        }
      >
        <form id="rename-passkey" onSubmit={saveName}>
          <TextField
            label="Passkey name"
            maxLength={100}
            autoComplete="off"
            value={renaming?.name ?? ""}
            onChange={(e) => renaming && setRenaming({ ...renaming, name: e.target.value })}
          />
        </form>
      </Dialog>
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing ? nameOf(removing) : "this passkey"}?`}
        actions={
          <>
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (removing) removePasskey.mutate(removing.id);
                setRemoving(null);
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        <p>
          {last
            ? `It is your last passkey. You can still sign in with a link sent to ${email}.`
            : "It no longer signs you in to Travelog. Your device may still offer it until you delete it there."}
        </p>
      </Dialog>
    </Part>
  );
}

/** Adding a passkey needs a sign-in from the last day, so nobody adds one on a device left open. */
function SignInAgainPrompt({
  email,
  withPasskey,
  onConfirmed,
}: {
  email: string;
  withPasskey: boolean;
  onConfirmed: () => void;
}) {
  const { confirmWithPasskey, sendSignInLink } = useAccountMutations();
  let action: ReactNode;
  if (sendSignInLink.isSuccess)
    action = <p>We sent a link to {email}. Open it on this device, then add the passkey.</p>;
  else
    action = (
      <div className={styles.actions}>
        {withPasskey && (
          <Button
            icon="passkey"
            busy={confirmWithPasskey.isPending}
            onClick={() => confirmWithPasskey.mutate(undefined, { onSuccess: onConfirmed })}
          >
            Use a passkey you have
          </Button>
        )}
        <Button icon="mail" busy={sendSignInLink.isPending} onClick={() => sendSignInLink.mutate(email)}>
          Send me a sign-in link
        </Button>
      </div>
    );
  return (
    <div className={styles.form}>
      <p role="alert">You signed in more than a day ago. Confirm it's you before adding a passkey.</p>
      {action}
    </div>
  );
}

function DevicesSection({ sessionId }: { sessionId: string }) {
  const devices = useQuery(devicesQuery);
  const { signOutDevice } = useAccountMutations();
  const signOut = useSignOut();
  const list = devices.data ?? [];
  const here = list.filter((d) => d.id === sessionId);
  const others = list.filter((d) => d.id !== sessionId);
  return (
    <Part title="Signed in on">
      {devices.isError && <p className={styles.error}>Couldn't load where you are signed in.</p>}
      <ul className={styles.list} aria-label="Signed in on">
        {[...here, ...others].map((d) => {
          const current = d.id === sessionId;
          const name = d.userAgent ? deviceName(d.userAgent) : "Unknown device";
          return (
            <li key={d.id}>
              <ListRow
                title={name}
                meta={current ? "This device" : `Last seen ${dayOf(d.lastSeen)}`}
                trailing={
                  <Button
                    variant="text"
                    aria-label={current ? "Sign out here" : `Sign out ${name}`}
                    busy={!current && signOutDevice.isPending && signOutDevice.variables === d.id}
                    onClick={() => (current ? signOut.signOut() : signOutDevice.mutate(d.id))}
                  >
                    Sign out
                  </Button>
                }
              />
            </li>
          );
        })}
      </ul>
      {signOut.dialog}
    </Part>
  );
}
