import { useState, type FormEvent, type ReactNode } from "react";
import {
  Button,
  Dialog,
  EmptyState,
  Icon,
  IconButton,
  LabelTab,
  LinkButton,
  ListRow,
  TextField,
  useToast,
} from "../../components/index.ts";
import { useRouteMutations } from "../../data/route.ts";
import { useSharing, useSharingMutations, type Sharing } from "../../data/sharing.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { useAppConfig } from "../../lib/config.ts";
import type { DateRange } from "../dateRange.ts";
import { RangeCalendar } from "../RangeCalendar.tsx";
import { destinationName } from "../route/RouteTimeline.tsx";
import { stopBand } from "../route/forms.tsx";
import { DataCredits, ServerVersion } from "../ServerVersion.tsx";
import { TripFrame } from "../TripFrame.tsx";
import styles from "./Settings.module.css";
import { separated } from "../../components/Separated.tsx";

/** Copies to the clipboard and says so. */
function useCopy() {
  const toast = useToast();
  return async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ message: `${what} copied`, icon: "content_copy" });
    } catch {
      toast.show({ message: `Couldn't copy: select the ${what} and copy it by hand`, icon: "error" });
    }
  };
}

/** A secret or long URL in a read-only field, with a Copy button next to it. */
function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const copy = useCopy();
  return (
    <div className={styles.section}>
      <div className={styles.inline}>
        <TextField
          label={label}
          value={value}
          readOnly
          mono
          aria-description={hint}
          onFocus={(e) => e.currentTarget.select()}
        />
        <IconButton icon="content_copy" label={`Copy the ${label}`} onClick={() => copy(value, label)} />
      </div>
      {hint && <p className={`${styles.small} ${styles.muted}`}>{hint}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <LabelTab as="h2">{title}</LabelTab>
      {children}
    </section>
  );
}

/** Name and dates. Moving the dates keeps the Stops where they are; the server says when they don't fit. */
function TripSection({ tripId, overview }: { tripId: string; overview: Overview }) {
  const { trip } = overview;
  const { patchTrip } = useRouteMutations(tripId);
  const toast = useToast();
  const [name, setName] = useState(trip.name);
  const [dates, setDates] = useState<DateRange>({ start: trip.startDate, end: trip.endDate });
  const [error, setError] = useState<string | null>(null);
  const changed = name.trim() !== trip.name || dates.start !== trip.startDate || dates.end !== trip.endDate;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the Trip a name.");
    const { start: startDate, end: endDate } = dates;
    if (!startDate || !endDate) return setError("Pick the day you're back home on the calendar.");
    if (endDate < startDate) return setError("The Trip can't end before it starts.");
    patchTrip.mutate(
      { name: name.trim(), startDate, endDate },
      {
        onSuccess: () => toast.show({ message: "Trip saved", icon: "check" }),
        // The server refuses dates that would leave Stops out, and says which.
        onError: (e) => setError(e.message),
      },
    );
  };
  return (
    <Section title="Trip">
      <form className={styles.form} aria-label="Trip name and dates" onSubmit={submit} noValidate>
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        <RangeCalendar
          label="Leave home and Back home"
          unit="days"
          value={dates}
          onChange={setDates}
          ends={{ start: "Leave home", end: "Back home" }}
          prompts={{ start: "Pick the day you leave home", end: "pick the day you're back home" }}
          bands={overview.stops.map((s) => stopBand(s, destinationName(overview, s.destinationId).name))}
          bandsLabel="Nights at the Stops"
        />
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <Button
            type="submit"
            variant="primary"
            busy={patchTrip.isPending}
            disabledReason={changed ? undefined : "Nothing changed yet"}
          >
            Save
          </Button>
        </div>
      </form>
    </Section>
  );
}

const roleText = { owner: "Owner", coeditor: "Co-editor" } as const;

function PeopleSection({ tripId, sharing }: { tripId: string; sharing: Sharing }) {
  const m = useSharingMutations(tripId);
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Sharing["members"][number] | null>(null);

  const invite = (event: FormEvent) => {
    event.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError("Enter an email address");
    setError(null);
    m.invite.mutate(value, {
      onSuccess: (result) => {
        setEmail("");
        toast.show({
          message:
            result.status === "member"
              ? `${result.email} is now a Co-editor`
              : `${result.email} is invited: they get access when they first sign in`,
          icon: "person_add",
        });
      },
    });
  };

  return (
    <Section title="People">
      <p className={`${styles.text} ${styles.muted}`}>
        Co-editors can change everything in this Trip. Only you, the Owner, manage who has access.
      </p>
      <ul className={styles.list} aria-label="People with access">
        {sharing.members.map((member) => {
          const who = member.name || member.email || "Someone";
          return (
            <li key={member.userId}>
              <ListRow
                media={<Icon name={member.role === "owner" ? "shield_person" : "person"} size={24} />}
                title={who}
                meta={separated([member.email !== who && member.email, roleText[member.role]])}
                trailing={
                  member.role !== "owner" && (
                    <IconButton
                      icon="person_remove"
                      label={`Remove ${who}`}
                      onClick={() => setRemoving(member)}
                    />
                  )
                }
              />
            </li>
          );
        })}
        {sharing.invites.map((invite) => (
          <li key={invite.id}>
            <ListRow
              media={<Icon name="schedule_send" size={24} />}
              title={invite.email}
              meta={separated(["Invited", "gets access on first sign-in"])}
              trailing={
                <IconButton
                  icon="cancel"
                  label={`Withdraw the invite for ${invite.email}`}
                  busy={m.withdrawInvite.isPending && m.withdrawInvite.variables === invite.id}
                  onClick={() =>
                    m.withdrawInvite.mutate(invite.id, {
                      onSuccess: () =>
                        toast.show({ message: `Invite for ${invite.email} withdrawn`, icon: "check" }),
                    })
                  }
                />
              }
            />
          </li>
        ))}
      </ul>
      <form className={styles.inline} aria-label="Invite a Co-editor" onSubmit={invite} noValidate>
        <TextField
          label="Invite a Co-editor by email"
          type="email"
          autoComplete="off"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error ?? undefined}
        />
        <Button type="submit" icon="person_add" busy={m.invite.isPending}>
          Invite
        </Button>
      </form>
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        label="Remove Co-editor"
        title={`Remove ${removing?.name || removing?.email}?`}
        actions={
          <>
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (removing) m.removeMember.mutate(removing.userId);
                setRemoving(null);
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        <p>They lose access to this Trip at once. Their changes stay.</p>
      </Dialog>
    </Section>
  );
}

const hiddenFromViewers = [
  { icon: "confirmation_number", text: "Booking references and tickets" },
  { icon: "payments", text: "Prices" },
  { icon: "airline_seat_recline_normal", text: "Seats, cars and platforms" },
  { icon: "home_pin", text: "Stay addresses" },
  { icon: "sticky_note_2", text: "Notes and links" },
];

function ShareLinkSection({ tripId, sharing }: { tripId: string; sharing: Sharing }) {
  const m = useSharingMutations(tripId);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return (
    <Section title="Share link">
      <p className={styles.text}>
        Anyone with the Share link sees the route, the dates, the Day Plans and the map, read-only and without
        signing in. Hidden from them:
      </p>
      <ul className={`${styles.hidden} ${styles.small}`} aria-label="Hidden from Share link viewers">
        {hiddenFromViewers.map((h) => (
          <li key={h.text}>
            <Icon name={h.icon} size={16} />
            {h.text}
          </li>
        ))}
      </ul>
      {sharing.shareUrl ? (
        <>
          <CopyField label="Share link" value={sharing.shareUrl} />
          <div className={styles.actions}>
            <LinkButton href={sharing.shareUrl} target="_blank" rel="noreferrer" icon="open_in_new">
              Open
            </LinkButton>
            <Button variant="danger" icon="link_off" onClick={() => setConfirm(true)}>
              Revoke the Share link
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.actions}>
          <Button
            icon="add_link"
            busy={m.enableLink.isPending}
            onClick={() =>
              m.enableLink.mutate(undefined, {
                onSuccess: () => toast.show({ message: "Share link created", icon: "link" }),
              })
            }
          >
            Create a Share link
          </Button>
        </div>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        label="Revoke Share link"
        title="Revoke the Share link?"
        actions={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                m.revokeLink.mutate(undefined, {
                  onSuccess: () => toast.show({ message: "Share link revoked", icon: "link_off" }),
                });
              }}
            >
              Revoke
            </Button>
          </>
        }
      >
        <p>The link stops working at once. A new Share link gets a new address.</p>
      </Dialog>
    </Section>
  );
}

function CalendarSection({ tripId, sharing }: { tripId: string; sharing: Sharing }) {
  const m = useSharingMutations(tripId);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return (
    <Section title="Calendar">
      <p className={styles.text}>
        A calendar feed with every Segment and each Stay's check-in and check-out, kept up to date. Subscribe
        to it, don't import it: in Google Calendar use Other calendars → From URL, in Apple Calendar File →
        New Calendar Subscription.
      </p>
      <CopyField
        label="Calendar URL"
        value={sharing.icsUrl}
        hint="Secret: anyone with this URL can read the bookings' times."
      />
      <div className={styles.actions}>
        <Button icon="autorenew" busy={m.rotateIcs.isPending} onClick={() => setConfirm(true)}>
          New secret URL
        </Button>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        label="Calendar URL"
        title="Make a new Calendar URL?"
        actions={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                m.rotateIcs.mutate(undefined, {
                  onSuccess: () => toast.show({ message: "New Calendar URL made", icon: "autorenew" }),
                });
              }}
            >
              Make a new URL
            </Button>
          </>
        }
      >
        <p>Calendars subscribed to the old URL stop updating. Subscribe again with the new one.</p>
      </Dialog>
    </Section>
  );
}

function ExportSection({ tripId }: { tripId: string }) {
  const href = (by: "day" | "destination") => `/api/trips/${tripId}/export.kml?by=${by}`;
  return (
    <Section title="Export">
      <p className={styles.text}>
        Every Idea with a place as KML for Google My Maps: Create a new map, then Import. My Maps takes at
        most 10 layers per map, so a long Trip fits better by Destination than by day.
      </p>
      <div className={styles.actions}>
        <LinkButton href={href("day")} download icon="download">
          KML by day
        </LinkButton>
        <LinkButton href={href("destination")} download icon="download">
          KML by Destination
        </LinkButton>
      </div>
    </Section>
  );
}

function AgentsSection() {
  const config = useAppConfig();
  const mcpUrl = config.data?.mcpUrl;
  return (
    <Section title="Agents">
      <p className={styles.text}>
        Claude, or another agent that speaks MCP, can read this Trip, enter bookings from confirmation emails
        and turn Inbox items into Ideas. Its changes show in the Trip's history as made by the agent.
      </p>
      {mcpUrl ? (
        <>
          <CopyField label="MCP URL" value={mcpUrl} />
          <ol className={`${styles.steps} ${styles.small}`}>
            <li>
              In Claude: Settings → Connectors → Add custom connector, with this URL. Leave the OAuth fields
              empty.
            </li>
            <li>Connect, sign in to Travelog if asked, and choose Read only or Read and change.</li>
            <li>Tick Also allow deleting only if you want that. To change it later, connect again.</li>
          </ol>
          <p className={`${styles.small} ${styles.muted}`}>
            Signing in an agent needs https: plain http only works on localhost, for trying it out.
          </p>
        </>
      ) : (
        <p className={`${styles.text} ${styles.muted}`}>
          {config.isPending
            ? "Checking the server…"
            : "MCP is off on this server: it needs an https BASE_URL (for example through Tailscale Funnel) and an AUTH_SECRET."}
        </p>
      )}
    </Section>
  );
}

/** Trip settings and who can see the Trip. Only the Owner sees and changes these. */
export function SettingsPage({ tripId }: { tripId: string }) {
  const overview = useOverview(tripId).data;
  const owner = overview?.role === "owner";
  const sharing = useSharing(tripId, { enabled: owner });

  let content: ReactNode;
  if (!overview) content = null;
  else if (!owner)
    content = (
      <EmptyState icon="lock" title="Only the Owner manages sharing">
        Ask the Owner of {overview.trip.name} to invite someone, share a link or change the dates.
      </EmptyState>
    );
  else
    content = (
      <>
        <TripSection
          key={`${overview.trip.name}|${overview.trip.startDate}|${overview.trip.endDate}`}
          tripId={tripId}
          overview={overview}
        />
        {sharing.isError && (
          <p className={styles.error}>Couldn't load the sharing settings: {sharing.error.message}</p>
        )}
        {sharing.data && (
          <>
            <PeopleSection tripId={tripId} sharing={sharing.data} />
            <ShareLinkSection tripId={tripId} sharing={sharing.data} />
            <CalendarSection tripId={tripId} sharing={sharing.data} />
          </>
        )}
        <ExportSection tripId={tripId} />
        <AgentsSection />
      </>
    );

  const page = (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.h1}>Sharing and settings</h1>
        {overview && <p className={styles.muted}>{overview.trip.name}</p>}
      </div>
      {content}
      <ServerVersion className={`${styles.small} ${styles.muted}`} />
      <DataCredits className={`${styles.small} ${styles.muted}`} />
    </div>
  );
  return (
    <TripFrame
      tripId={tripId}
      view="route"
      crumbs={[{ label: "Sharing and settings" }]}
      listLabel="Sharing and settings"
      list={page}
      phone={{ tab: "more", title: "Sharing and settings", content: page }}
    />
  );
}
