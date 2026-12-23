import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Dialog, Icon, IconButton, ListRow, separated, TextField } from "../../components/index.ts";
import {
  devicesQuery,
  passkeysQuery,
  SignInAgain,
  useAccountMutations,
  type Passkey,
} from "../../data/account.ts";
import { deviceName, passkeysSupported, useSession, type Session } from "../../lib/auth.ts";
import { MapAppField } from "../MapAppField.tsx";
import { formatLongDate } from "../route/format.ts";
import { useSignOut } from "../SignOut.tsx";
import { Section } from "./Section.tsx";
import styles from "./Settings.module.css";

/** An ISO time as the day it was here: "21 Apr 2027". */
function day(iso: string) {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return formatLongDate(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`);
}

/** The signed-in person's own settings: nobody else sees or changes these. */
export function AccountSettings() {
  const session = useSession();
  if (!session.data)
    return session.isError ? (
      <p className={styles.error}>Your account loads when you're back online.</p>
    ) : null;
  const { data } = session;
  return (
    <>
      <NameSection key={data.user.name} user={data.user} />
      <Section title="This device" as="h3">
        <MapAppField />
      </Section>
      <PasskeysSection email={data.user.email} />
      <DevicesSection sessionId={data.session.id} />
    </>
  );
}

function NameSection({ user }: { user: Session["user"] }) {
  const { rename } = useAccountMutations();
  const [name, setName] = useState(user.name);
  const wanted = name.trim();
  return (
    <Section title="Account" as="h3">
      <form
        className={styles.inline}
        aria-label="Your name"
        onSubmit={(event) => {
          event.preventDefault();
          if (wanted && wanted !== user.name) rename.mutate(wanted);
        }}
      >
        <TextField label="Name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button
          type="submit"
          busy={rename.isPending}
          disabledReason={!wanted ? "Type a name" : wanted === user.name ? "Nothing changed yet" : undefined}
        >
          Save name
        </Button>
      </form>
      <TextField label="Email" value={user.email} readOnly />
    </Section>
  );
}

/** What a passkey is kept in, as far as the browser told when it was added. */
function passkeyKind({ synced, transports }: Passkey): { icon: string; text: string } {
  if (synced) return { icon: "passkey", text: "Synced to your other devices" };
  if (transports.includes("internal")) return { icon: "devices", text: "On one device only" };
  return transports.length > 0
    ? { icon: "security_key", text: "Security key" }
    : { icon: "passkey", text: "On one device only" };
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
    <Section title="Passkeys" as="h3">
      <p className={styles.text}>
        Sign in with your fingerprint, face or screen lock. A sign-in link by email always works too.
      </p>
      {passkeys.isError && <p className={styles.error}>Couldn't load your passkeys.</p>}
      {passkeys.isSuccess && list.length === 0 && (
        <p className={`${styles.text} ${styles.muted}`}>You have no passkey yet.</p>
      )}
      {list.length > 0 && (
        <ul className={styles.list} aria-label="Your passkeys">
          {list.map((p) => {
            const kind = passkeyKind(p);
            return (
              <li key={p.id}>
                <ListRow
                  media={<Icon name={kind.icon} size={24} />}
                  title={nameOf(p)}
                  meta={separated([
                    kind.text,
                    p.createdAt && `added ${day(p.createdAt)}`,
                    p.lastUsedAt ? `last used ${day(p.lastUsedAt)}` : "not used yet",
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
        <p className={`${styles.text} ${styles.muted}`}>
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
          <Button icon="add" busy={addPasskey.isPending} onClick={() => addPasskey.mutate(undefined)}>
            Add a passkey
          </Button>
        </div>
      )}
      <Dialog
        open={!!renaming}
        onClose={() => setRenaming(null)}
        label="Rename passkey"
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
        label="Remove passkey"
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
    </Section>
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
    <div className={styles.section}>
      <p className={styles.text} role="alert">
        You signed in more than a day ago. Confirm it's you before adding a passkey.
      </p>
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
    <Section title="Signed in on" as="h3">
      {devices.isError && <p className={styles.error}>Couldn't load where you are signed in.</p>}
      <ul className={styles.list} aria-label="Signed in on">
        {[...here, ...others].map((d) => {
          const current = d.id === sessionId;
          const name = d.userAgent ? deviceName(d.userAgent) : "Unknown device";
          return (
            <li key={d.id}>
              <ListRow
                media={<Icon name={current ? "where_to_vote" : "devices"} size={24} />}
                title={name}
                meta={current ? "This device" : `Last seen ${day(d.lastSeen)}`}
                trailing={
                  <Button
                    variant="quiet"
                    icon="logout"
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
    </Section>
  );
}
