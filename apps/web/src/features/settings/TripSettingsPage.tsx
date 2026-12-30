import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  IconButton,
  LinkButton,
  ListRow,
  PickField,
  TextField,
  useToast,
} from "../../components/index.ts";
import { useRouteMutations } from "../../data/route.ts";
import { useSharing, useSharingMutations, type Sharing } from "../../data/sharing.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import type { DateRange } from "../dateRange.ts";
import { changesDates, planTripDates } from "../tripDates.ts";
import { TripDatesFields } from "../TripDatesFields.tsx";
import { TripPictureField } from "../pictures/TripPicture.tsx";
import { formatLongDate, formatShortDate } from "../route/format.ts";
import { TripFrame } from "../TripFrame.tsx";
import { useDraft } from "../useDraft.ts";
import { dayOf } from "./settingText.ts";
import { CopyField } from "./CopyField.tsx";
import { SettingsLayout, type SettingsSection } from "./SettingsLayout.tsx";
import { TripSettings } from "./TripSettings.tsx";
import styles from "./Settings.module.css";

/** The name saves by itself. */
function NameField({ tripId, overview }: { tripId: string; overview: Overview }) {
  const { patchTrip } = useRouteMutations(tripId);
  const toast = useToast();
  const saved = overview.trip.name;
  const [name, setName] = useDraft(saved);
  const save = () => {
    const wanted = name.trim();
    if (!wanted) setName(saved);
    else if (wanted !== saved)
      patchTrip.mutate({ name: wanted }, { onSuccess: () => toast.show({ message: "Name saved" }) });
  };
  return (
    <TextField
      label="Name"
      value={name}
      autoComplete="off"
      onChange={(event) => setName(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => event.key === "Enter" && save()}
    />
  );
}

/**
 * The dates open on a calendar and have a button of their own: a new start can move everything with it,
 * as from the Route header; otherwise the Stops stay where they are, and the server says when they
 * don't fit.
 */
function DatesField({ tripId, overview }: { tripId: string; overview: Overview }) {
  const { trip } = overview;
  const { patchTrip } = useRouteMutations(tripId);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [dates, setDates] = useState<DateRange>({ start: trip.startDate, end: trip.endDate });
  const [moveEverything, setMoveEverything] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const plan = planTripDates(trip, dates, moveEverything);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!plan.ok) return setError(plan.error);
    patchTrip.mutate(plan.patch, {
      onSuccess: () => {
        setEditing(false);
        toast.show({ message: "Dates saved" });
      },
      // The server refuses dates that would leave Stops out, and says which.
      onError: (e) => setError(e.message),
    });
  };
  return (
    <>
      <PickField
        label="Dates"
        value={`${formatShortDate(trip.startDate)} – ${formatLongDate(trip.endDate)}`}
        icon="edit_calendar"
        open={editing}
        onClick={() => setEditing(!editing)}
      />
      {editing && (
        <form className={styles.form} aria-label="Trip dates" onSubmit={submit} noValidate>
          <TripDatesFields
            overview={overview}
            value={dates}
            onChange={setDates}
            moveEverything={moveEverything}
            onMoveEverythingChange={setMoveEverything}
          />
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <Button
              type="submit"
              busy={patchTrip.isPending}
              disabledReason={changesDates(trip, plan) ? undefined : "Nothing changed yet"}
            >
              Save dates
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

/** Where "Share this Trip" in the menu leads. */
const SHARE = "share";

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
        });
      },
    });
  };

  return (
    <>
      <ul className={styles.list} aria-label="People with access">
        {sharing.members.map((member) => {
          const who = member.name || member.email || "Someone";
          return (
            <li key={member.userId}>
              <ListRow
                title={who}
                meta={member.email !== who && member.email}
                trailing={
                  <>
                    <span className={styles.role}>{roleText[member.role]}</span>
                    {member.role !== "owner" && (
                      <IconButton icon="close" label={`Remove ${who}`} onClick={() => setRemoving(member)} />
                    )}
                  </>
                }
              />
            </li>
          );
        })}
        {sharing.invites.map((invite) => (
          <li key={invite.id}>
            <ListRow
              title={invite.email}
              meta={`Invited ${dayOf(invite.createdAt)}, not accepted yet`}
              trailing={
                <IconButton
                  icon="close"
                  label={`Withdraw the invite for ${invite.email}`}
                  busy={m.withdrawInvite.isPending && m.withdrawInvite.variables === invite.id}
                  onClick={() =>
                    m.withdrawInvite.mutate(invite.id, {
                      onSuccess: () => toast.show({ message: `Invite for ${invite.email} withdrawn` }),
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
        <Button type="submit" busy={m.invite.isPending}>
          Invite
        </Button>
      </form>
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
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
    </>
  );
}

function ShareLinkSection({ tripId, sharing }: { tripId: string; sharing: Sharing }) {
  const m = useSharingMutations(tripId);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      {sharing.shareUrl && <CopyField label="Share link" value={sharing.shareUrl} opens />}
      <div className={styles.note}>
        <p className={styles.small}>
          Shows the route, days and map. Hides booking references, tickets, prices, seats, cars and platforms,
          Stay addresses, notes and links.
        </p>
        {sharing.shareUrl && (
          <Button variant="text" aria-label="Revoke the Share link" onClick={() => setConfirm(true)}>
            Revoke
          </Button>
        )}
      </div>
      {!sharing.shareUrl && (
        <div className={styles.actions}>
          <Button
            busy={m.enableLink.isPending}
            onClick={() =>
              m.enableLink.mutate(undefined, {
                onSuccess: () => toast.show({ message: "Share link created" }),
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
        title="Revoke the Share link?"
        actions={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                m.revokeLink.mutate(undefined, {
                  onSuccess: () => toast.show({ message: "Share link revoked" }),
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
    </>
  );
}

function CalendarSection({ tripId, sharing }: { tripId: string; sharing: Sharing }) {
  const m = useSharingMutations(tripId);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const shown = m.icsVisits.isPending ? m.icsVisits.variables : sharing.icsVisits;
  return (
    <>
      <CopyField label="Calendar URL" value={sharing.icsUrl} />
      <label className={styles.switch}>
        <span>
          Planned Visits and titles of days
          <span className={styles.small}>Legs and Stays are always in it.</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={shown}
          aria-checked={shown}
          disabled={m.icsVisits.isPending}
          onChange={(e) => m.icsVisits.mutate(e.target.checked)}
        />
      </label>
      <div className={styles.note}>
        <p className={styles.small}>
          Secret: anyone with this URL can read when you are where. Subscribe to it, don't import it: in
          Google Calendar use Other calendars → From URL, in Apple Calendar File → New Calendar Subscription.
        </p>
        <Button variant="text" busy={m.rotateIcs.isPending} onClick={() => setConfirm(true)}>
          New secret URL
        </Button>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Make a new Calendar URL?"
        actions={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                m.rotateIcs.mutate(undefined, {
                  onSuccess: () => toast.show({ message: "New Calendar URL made" }),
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
    </>
  );
}

function ExportSection({ tripId }: { tripId: string }) {
  const href = (by: "day" | "destination") => `/api/trips/${tripId}/export.kml?by=${by}`;
  return (
    <>
      <div className={styles.actions}>
        <LinkButton href={href("day")} download icon="download">
          KML by day
        </LinkButton>
        <LinkButton href={href("destination")} download icon="download">
          KML by Destination
        </LinkButton>
      </div>
      <p className={styles.small}>
        In My Maps: Create a new map, then Import. It takes at most 10 layers per map, so a long Trip fits
        better by Destination than by day.
      </p>
    </>
  );
}

/**
 * What belongs to this Trip and everyone on it. A Co-editor changes the same settings as the Owner; only
 * sharing stays with the Owner.
 */
export function TripSettingsPage({ tripId }: { tripId: string }) {
  const overview = useOverview(tripId).data;
  const owner = overview?.role === "owner";
  const sharing = useSharing(tripId, { enabled: owner });

  // A link to one of the sections, once they are there.
  const hash = useLocation({ select: (l) => l.hash });
  const ready = !!overview && (!owner || !sharing.isPending);
  useEffect(() => {
    if (hash && ready) document.getElementById(hash)?.scrollIntoView();
  }, [hash, ready]);

  const sections: SettingsSection[] = overview
    ? [
        {
          id: "trip",
          title: "Trip",
          content: (
            <>
              <TripPictureField tripId={tripId} overview={overview} />
              <NameField tripId={tripId} overview={overview} />
              <DatesField
                key={`${overview.trip.startDate}|${overview.trip.endDate}`}
                tripId={tripId}
                overview={overview}
              />
            </>
          ),
        },
        {
          id: "defaults",
          title: "Defaults",
          text: (
            <>
              Change only what is different on this Trip. The rest follows{" "}
              <Link to="/settings" search={{ from: tripId }} hash="defaults" className={styles.link}>
                Settings
              </Link>
              .
            </>
          ),
          content: <TripSettings tripId={tripId} overview={overview} />,
        },
        {
          id: SHARE,
          title: "People",
          text: owner && "Co-editors can change the Trip, but not share it.",
          content: (
            <>
              {!owner && (
                <p className={styles.muted}>
                  Only the Owner of {overview.trip.name} invites people and shares links.
                </p>
              )}
              {sharing.isError && (
                <p className={styles.error}>Couldn't load the sharing settings: {sharing.error.message}</p>
              )}
              {sharing.data && <PeopleSection tripId={tripId} sharing={sharing.data} />}
            </>
          ),
        },
        ...(sharing.data
          ? [
              {
                id: "share-link",
                title: "Share link",
                text: "For people without an account. Read-only.",
                content: <ShareLinkSection tripId={tripId} sharing={sharing.data} />,
              },
              {
                id: "calendar",
                title: "Calendar",
                text: "Every Segment, check-in and check-out, kept up to date.",
                content: <CalendarSection tripId={tripId} sharing={sharing.data} />,
              },
            ]
          : []),
        {
          id: "export",
          title: "Export",
          text: "Every Idea with a place, for Google My Maps.",
          content: <ExportSection tripId={tripId} />,
        },
      ]
    : [];
  const navigate = useNavigate();
  const page = overview && (
    <SettingsLayout
      title="Trip settings"
      text={`${overview.trip.name}. Everyone on this Trip shares these.`}
      sections={sections}
      inTrip
    />
  );
  return (
    <TripFrame
      tripId={tripId}
      listLabel="Trip settings"
      list={page}
      phone={{
        tab: "more",
        title: <h1>Trip settings</h1>,
        back: {
          label: "Back to More",
          onClick: () => void navigate({ to: "/trips/$tripId/more", params: { tripId } }),
        },
        content: page,
      }}
    />
  );
}
